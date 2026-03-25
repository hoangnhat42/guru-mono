"""Step 2: Planner — converts spec into a file operation plan.

Determines which files to create/modify/delete, their dependency order,
and whether frontend, backend, or both need work.
"""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from typing import Optional

from litellm import acompletion

from src.models.spec import AppSpec
from src.pipeline.base import load_prompt, extract_json, build_messages

logger = logging.getLogger(__name__)


@dataclass
class FileOperation:
    action: str  # create, modify, delete
    path: str
    reason: str
    scope: str  # frontend, backend
    depends_on: list[str] = field(default_factory=list)
    sections: list[str] = field(default_factory=list)


@dataclass
class FilePlan:
    operations: list[FileOperation]
    build_order: list[str]  # ["backend", "frontend"] or ["frontend"]
    estimated_files: int


async def plan_from_spec(
    spec: AppSpec,
    file_tree: str,
    include_backend: bool,
    model_id: str,
    api_key: str,
) -> FilePlan:
    """Generate a file plan from the spec using LLM.

    Falls back to deterministic planning if LLM fails.
    """
    system_prompt = load_prompt("plan")

    user_content = (
        f"Application spec:\n{spec.model_dump_json(indent=2, by_alias=True)}\n\n"
        f"Current file tree:\n{file_tree}\n\n"
        f"Include backend: {include_backend}"
    )

    try:
        response = await acompletion(
            model=model_id,
            messages=build_messages(system_prompt, user_content, model_id),
            api_key=api_key,
            max_tokens=4000,
            temperature=0.0,
            stream=False,
        )

        data = extract_json(response.choices[0].message.content)
        if data and "operations" in data:
            ops = [
                FileOperation(
                    action=op.get("action", "create"),
                    path=op.get("path", ""),
                    reason=op.get("reason", ""),
                    scope=op.get("scope", "frontend"),
                    depends_on=op.get("depends_on", []),
                    sections=op.get("sections", []),
                )
                for op in data["operations"]
                if op.get("path")
            ]
            return FilePlan(
                operations=ops,
                build_order=data.get("build_order", ["frontend"]),
                estimated_files=data.get("estimated_files", len(ops)),
            )
    except Exception as e:
        logger.warning(f"[planner] LLM plan failed, using deterministic: {e}")

    return deterministic_plan(spec, file_tree, include_backend)


def deterministic_plan(
    spec: AppSpec,
    file_tree: str,
    include_backend: bool,
) -> FilePlan:
    """Generate a file plan deterministically from the spec.

    This is the fallback when LLM planning fails. It uses simple rules
    to map spec entities/screens to files.
    """
    ops: list[FileOperation] = []
    tree_lower = file_tree.lower()

    def file_exists(path: str) -> bool:
        return path.lower() in tree_lower

    auth_enabled = spec.auth.enabled if spec.auth else False

    # --- Frontend ---

    # Types file
    ops.append(FileOperation(
        action="create", path="src/types/index.ts",
        reason="TypeScript interfaces for all entities",
        scope="frontend",
    ))

    # ErrorBoundary is provided by the React template — no need to generate.
    # It's imported by the deterministic router.tsx via errorElement.

    # Auth files (when spec.auth.enabled)
    auth_page_paths: list[str] = []
    if auth_enabled:
        ops.append(FileOperation(
            action="create", path="src/contexts/AuthContext.tsx",
            reason="Auth context: user state, login/logout/register, token in localStorage",
            scope="frontend",
        ))
        ops.append(FileOperation(
            action="create", path="src/components/ProtectedRoute.tsx",
            reason="Redirects unauthenticated users to /login",
            scope="frontend", depends_on=["src/contexts/AuthContext.tsx"],
        ))
        login_path = "src/pages/Login.tsx"
        register_path = "src/pages/Register.tsx"
        ops.append(FileOperation(
            action="create", path=login_path,
            reason="Login page with email/password form",
            scope="frontend", depends_on=["src/contexts/AuthContext.tsx"],
        ))
        ops.append(FileOperation(
            action="create", path=register_path,
            reason="Register page with name/email/password form",
            scope="frontend", depends_on=["src/contexts/AuthContext.tsx"],
        ))
        auth_page_paths = [login_path, register_path]

    # Router — depends on all page files + Layout (must be written LAST before App.tsx)
    page_paths = [f"src/pages/{screen.name}.tsx" for screen in spec.screens]
    ops.append(FileOperation(
        action="create", path="src/router.tsx",
        reason="Route definitions for all pages",
        scope="frontend", depends_on=page_paths + auth_page_paths + ["src/components/layout/Layout.tsx"],
    ))

    # App.tsx — wraps with AuthProvider when auth is enabled
    app_deps = ["src/router.tsx"]
    if auth_enabled:
        app_deps.append("src/contexts/AuthContext.tsx")
    ops.append(FileOperation(
        action="create", path="src/App.tsx",
        reason="App entry with RouterProvider" + (" and AuthProvider" if auth_enabled else ""),
        scope="frontend", depends_on=app_deps,
    ))

    # Pages from screens — these are independent and generate in parallel
    for screen in spec.screens:
        page_name = screen.name
        path = f"src/pages/{page_name}.tsx"
        ops.append(FileOperation(
            action="create", path=path,
            reason=f"{screen.type.value} page for {screen.entity or 'dashboard'}",
            scope="frontend", depends_on=["src/types/index.ts"],
        ))

    # Layout — depends on pages (so it's written AFTER pages exist)
    layout_reason = "Main layout with sidebar navigation"
    if not auth_enabled:
        layout_reason += ". Auth is DISABLED — do NOT import AuthContext or useAuth"
    ops.append(FileOperation(
        action="create", path="src/components/layout/Layout.tsx",
        reason=layout_reason,
        scope="frontend", depends_on=page_paths,
    ))

    # --- Backend (optional) ---
    if include_backend and spec.entities:
        build_order = ["backend", "frontend"]

        # NOTE: backend/db/db.go is platform-provided (READ-ONLY) — NEVER regenerate it.
        # The template already contains MustConnect() and RunMigrations() implementations.

        # Auth backend files (when auth.enabled)
        auth_handler_path: list[str] = []
        if auth_enabled:
            ops.append(FileOperation(
                action="create",
                path="backend/db/migrations/001_create_users.sql",
                reason="Users table for authentication",
                scope="backend",
            ))
            ops.append(FileOperation(
                action="create",
                path="backend/middleware/auth.go",
                reason="JWT RequireAuth middleware",
                scope="backend",
            ))
            auth_h = "backend/handlers/auth_handler.go"
            ops.append(FileOperation(
                action="create", path=auth_h,
                reason="Register, Login, Me endpoints",
                scope="backend", depends_on=["backend/middleware/auth.go"],
            ))
            auth_handler_path = [auth_h]

        # Migrations (entity tables start at 002 when auth is enabled)
        start_idx = 2 if auth_enabled else 1
        for i, entity in enumerate(spec.entities, start_idx):
            path = f"backend/db/migrations/{i:03d}_create_{entity.table}.sql"
            ops.append(FileOperation(
                action="create", path=path,
                reason=f"Create {entity.table} table",
                scope="backend",
            ))

        # Models
        for entity in spec.entities:
            snake = _to_snake(entity.name)
            ops.append(FileOperation(
                action="create", path=f"backend/models/{snake}.go",
                reason=f"{entity.name} model struct",
                scope="backend",
            ))

        # Handlers
        handler_paths = []
        for entity in spec.entities:
            snake = _to_snake(entity.name)
            handler_path = f"backend/handlers/{snake}_handler.go"
            handler_paths.append(handler_path)
            ops.append(FileOperation(
                action="create", path=handler_path,
                reason=f"CRUD handlers for {entity.name}",
                scope="backend", depends_on=[f"backend/models/{snake}.go"],
            ))

        # Main entry — depends on all handler files (exact paths, not globs)
        ops.append(FileOperation(
            action="create", path="backend/main.go",
            reason="Server entry point, registers all routes"
                   + (" including auth" if auth_enabled else ""),
            scope="backend", depends_on=handler_paths + auth_handler_path,
        ))
    else:
        build_order = ["frontend"]

    return FilePlan(
        operations=ops,
        build_order=build_order,
        estimated_files=len(ops),
    )


def _to_snake(name: str) -> str:
    """Convert PascalCase to snake_case."""
    import re
    s = re.sub(r'(?<!^)(?=[A-Z])', '_', name).lower()
    return s
