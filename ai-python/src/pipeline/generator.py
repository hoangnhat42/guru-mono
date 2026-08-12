"""Step 3: Generator — produces code for each file in the plan.

Each file gets its own focused LLM call with a narrow prompt containing only
the spec subset and conventions relevant to that file. This replaces the old
monolithic agent loop approach.

Independent files (no depends_on) are generated in parallel batches for speed.
Dependent files are generated sequentially after their prerequisites.
"""
from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass
from typing import AsyncGenerator, Optional

from litellm import acompletion

from src.models.spec import AppSpec
from src.pipeline.base import load_prompt, load_shared, load_keyword_context, build_messages
from src.pipeline.planner import FileOperation, FilePlan

logger = logging.getLogger(__name__)

# Max concurrent LLM calls during parallel generation
PARALLEL_LIMIT = 4


@dataclass
class GeneratedFile:
    path: str
    content: str
    scope: str  # frontend, backend


def _deterministic_router(spec: AppSpec) -> str:
    """Generate router.tsx deterministically from spec screens.

    This MUST match the exact file names from the planner (screen.name + .tsx).
    Never let the LLM generate this file — it consistently gets names wrong.
    """
    auth_enabled = spec.auth.enabled if spec.auth else False
    imports = ['import { createBrowserRouter } from "react-router-dom";']
    imports.append('import Layout from "./components/layout/Layout";')

    # Page imports — MUST match planner: src/pages/{screen.name}.tsx
    for screen in spec.screens:
        imports.append(f'import {screen.name} from "./pages/{screen.name}";')

    if auth_enabled:
        imports.append('import Login from "./pages/Login";')
        imports.append('import Register from "./pages/Register";')

    lines = imports + [""]
    lines.append("const ErrorFallback = () => (")
    lines.append('  <div className="flex flex-col items-center justify-center min-h-screen gap-4 p-8">')
    lines.append('    <h1 className="text-2xl font-bold text-red-600">Something went wrong</h1>')
    lines.append('    <button onClick={() => window.location.reload()} className="px-4 py-2 bg-primary text-white rounded-md">Reload</button>')
    lines.append("  </div>")
    lines.append(");")
    lines.append("")
    lines.append("const router = createBrowserRouter([")
    lines.append("  {")
    lines.append('    path: "/",')
    lines.append("    element: <Layout />,")
    lines.append("    errorElement: <ErrorFallback />,")
    lines.append("    children: [")

    for screen in spec.screens:
        route = screen.route if screen.route != "/" else ""
        idx = f'index: true, ' if screen.route == "/" else ""
        path_attr = "" if screen.route == "/" else f'path: "{screen.route.lstrip("/")}", '
        lines.append(f"      {{ {idx}{path_attr}element: <{screen.name} /> }},")

    lines.append("    ],")
    lines.append("  },")

    if auth_enabled:
        lines.append('  { path: "/login", element: <Login /> },')
        lines.append('  { path: "/register", element: <Register /> },')

    lines.append("], {")
    lines.append("  basename: import.meta.env.BASE_URL,")
    lines.append("});")
    lines.append("")
    lines.append("export default router;")
    lines.append("")

    return "\n".join(lines)


def _deterministic_app(spec: AppSpec) -> str:
    """Generate App.tsx deterministically."""
    auth_enabled = spec.auth.enabled if spec.auth else False
    lines = [
        'import { RouterProvider } from "react-router-dom";',
        'import { QueryClient, QueryClientProvider } from "@tanstack/react-query";',
        'import { Toaster } from "@/components/ui/sonner";',
        'import router from "./router";',
    ]
    if auth_enabled:
        lines.append('import { AuthProvider } from "@/contexts/AuthContext";')

    lines.append("")
    lines.append("const queryClient = new QueryClient();")
    lines.append("")
    lines.append("export default function App() {")
    lines.append("  return (")
    lines.append("    <QueryClientProvider client={queryClient}>")
    if auth_enabled:
        lines.append("      <AuthProvider>")
    lines.append("        <RouterProvider router={router} />")
    lines.append("        <Toaster richColors />")
    if auth_enabled:
        lines.append("      </AuthProvider>")
    lines.append("    </QueryClientProvider>")
    lines.append("  );")
    lines.append("}")
    lines.append("")

    return "\n".join(lines)


def _deterministic_types(spec: AppSpec) -> str:
    """Generate types/index.ts deterministically from spec entities."""
    lines = []
    for entity in spec.entities:
        lines.append(f"export interface {entity.name} {{")
        for field in entity.fields:
            ts_type = {
                "uuid": "string", "string": "string", "text": "string",
                "integer": "number", "decimal": "number", "boolean": "boolean",
                "datetime": "string", "date": "string", "json": "Record<string, unknown>",
                "enum": " | ".join(f'"{v}"' for v in (field.enum_values or [])) or "string",
            }.get(field.type.value, "string")
            opt = "?" if not field.required and not field.primary else ""
            lines.append(f"  {field.name}{opt}: {ts_type};")
        lines.append("}")
        lines.append("")
    return "\n".join(lines)


async def generate_file(
    operation: FileOperation,
    spec: AppSpec,
    existing_content: Optional[str],
    model_id: str,
    api_key: str,
    include_backend: bool = False,
) -> GeneratedFile:
    """Generate code for a single file.

    Uses deterministic generation for wiring files (router, App, types)
    and LLM generation for page/component files.
    """
    # --- Deterministic generation for wiring files ---
    if operation.path == "src/router.tsx":
        return GeneratedFile(path=operation.path, content=_deterministic_router(spec), scope=operation.scope)
    if operation.path == "src/App.tsx":
        return GeneratedFile(path=operation.path, content=_deterministic_app(spec), scope=operation.scope)
    if operation.path == "src/types/index.ts":
        return GeneratedFile(path=operation.path, content=_deterministic_types(spec), scope=operation.scope)

    is_frontend = operation.scope == "frontend"

    # Build focused system prompt
    system_parts = []
    if is_frontend:
        system_parts.append(load_prompt("generate_frontend"))
    else:
        system_parts.append(load_prompt("generate_backend"))
    system_parts.append(load_shared("tech_stack"))
    if is_frontend:
        system_parts.append(load_shared("design_system"))
    system_parts.append(load_shared("security"))
    system_parts.append(load_shared("project_structure"))

    system_prompt = "\n\n".join(p for p in system_parts if p)

    # Build user message with relevant spec context
    spec_json = _relevant_spec_subset(spec, operation)
    user_parts = [
        f"File to generate: {operation.path}",
        f"Action: {operation.action}",
        f"Purpose: {operation.reason}",
        f"\nRelevant spec:\n{spec_json}",
    ]

    # Tell LLM the data strategy based on whether backend is being generated
    if is_frontend and operation.path.startswith("src/pages/"):
        if not include_backend:
            user_parts.append(
                "\nBackend is NOT available yet. "
                "Use localStorage for data persistence with full CRUD. "
                "Seed 3-5 realistic sample items on first load if localStorage is empty. "
                "Use useState + localStorage directly. "
                "For unique IDs use Math.random().toString(36).substring(2, 15) — NEVER crypto.randomUUID() (fails on HTTP)."
            )
        else:
            user_parts.append(
                "\nBackend IS available. "
                "Use @tanstack/react-query with api client from @/lib/api for all CRUD operations."
            )

    if operation.action == "modify" and existing_content:
        user_parts.append(f"\nCurrent file content:\n```\n{existing_content}\n```")
        user_parts.append("\nApply the changes described above. Output the COMPLETE updated file.")
    else:
        user_parts.append("\nGenerate the COMPLETE file content.")

    # Add all screens/endpoints info for router and entry files
    if operation.path in ("src/App.tsx", "src/router.tsx", "backend/main.go"):
        user_parts.append(f"\nFull spec (for routing/wiring):\n{spec.model_dump_json(indent=2, by_alias=True)}")

    user_content = "\n".join(user_parts)

    response = await acompletion(
        model=model_id,
        messages=build_messages(system_prompt, user_content, model_id),
        api_key=api_key,
        max_tokens=16000,
        temperature=0.1,
        stream=False,
    )

    content = response.choices[0].message.content or ""

    # Strip markdown fences if present
    content = _strip_fences(content)

    return GeneratedFile(path=operation.path, content=content, scope=operation.scope)


async def generate_all_single_call(
    plan: FilePlan,
    spec: AppSpec,
    model_id: str,
    api_key: str,
    include_backend: bool = False,
) -> AsyncGenerator[GeneratedFile, None]:
    """Generate ALL frontend pages in a SINGLE LLM call.

    Instead of generating each file separately (losing cross-file context),
    sends the full spec and asks the LLM to generate all pages at once.
    Wiring files (router, App, types) are still deterministic.

    This is the v0/Lovable approach: one call, full context, all files.
    """
    import re

    sorted_ops = _topological_sort(plan.operations)
    planned_paths = {op.path for op in plan.operations}

    # 1. Yield deterministic wiring files immediately
    for op in sorted_ops:
        if op.action == "delete":
            yield GeneratedFile(path=op.path, content="", scope=op.scope)
            continue
        if op.path == "src/router.tsx":
            yield GeneratedFile(path=op.path, content=_deterministic_router(spec), scope=op.scope)
            continue
        if op.path == "src/App.tsx":
            yield GeneratedFile(path=op.path, content=_deterministic_app(spec), scope=op.scope)
            continue
        if op.path == "src/types/index.ts":
            yield GeneratedFile(path=op.path, content=_deterministic_types(spec), scope=op.scope)
            continue

    # 2. Collect all LLM-generated files (pages + components)
    llm_ops = [
        op for op in sorted_ops
        if op.action != "delete"
        and op.path not in ("src/router.tsx", "src/App.tsx", "src/types/index.ts")
        and op.scope == "frontend"
    ]
    backend_ops = [op for op in sorted_ops if op.scope == "backend"]

    # 3. Generate ALL frontend pages in a single LLM call
    if llm_ops:
        system_parts = [
            load_prompt("generate_frontend"),
            load_shared("tech_stack"),
            load_shared("design_system"),
        ]
        system_prompt = "\n\n".join(p for p in system_parts if p)

        # Build a single prompt with full spec + all files to generate
        file_list = "\n".join(f"- {op.path}: {op.reason}" for op in llm_ops)
        spec_json = spec.model_dump_json(indent=2, by_alias=True)

        data_strategy = (
            "Backend is NOT available yet. "
            "Use localStorage for data persistence with full CRUD. "
            "Seed 3-5 realistic sample items on first load if localStorage is empty. "
            "Use useState + localStorage directly. "
            "For unique IDs use Math.random().toString(36).substring(2, 15) — NEVER crypto.randomUUID() (fails on HTTP)."
        ) if not include_backend else (
            "Backend IS available. "
            "Use @tanstack/react-query with api client from @/lib/api for all CRUD operations."
        )

        user_content = (
            f"Generate ALL of these files for the application.\n\n"
            f"## Files to generate:\n{file_list}\n\n"
            f"## Full application spec:\n{spec_json}\n\n"
            f"## Data strategy:\n{data_strategy}\n\n"
            f"## Output format\n"
            f"For EACH file, output:\n"
            f"===FILE: path/to/file.tsx===\n"
            f"<complete file content>\n"
            f"===END===\n\n"
            f"Generate ALL files listed above. Each file must be COMPLETE — no placeholders.\n"
            f"Make sure all files are consistent with each other (shared types, imports, navigation)."
        )

        try:
            response = await acompletion(
                model=model_id,
                messages=build_messages(system_prompt, user_content, model_id),
                api_key=api_key,
                max_tokens=32000,
                temperature=0.1,
                stream=False,
            )
            raw_output = response.choices[0].message.content or ""
        except Exception as e:
            logger.error(f"[generator] Single-call generation failed: {e}, falling back to per-file")
            # Fallback to per-file generation
            async for result in _generate_per_file(llm_ops, spec, model_id, api_key, include_backend, planned_paths):
                yield result
            return

        # Parse ===FILE: ...=== blocks
        file_blocks = re.findall(
            r'===FILE:\s*(.+?)\s*===\s*\n(.*?)===END===',
            raw_output,
            re.DOTALL,
        )

        generated_paths = set()
        for path, content in file_blocks:
            path = path.strip()
            content = content.strip()
            if not path or not content:
                continue
            content = _strip_fences(content)
            content = _strip_phantom_imports(content, planned_paths)
            content = _strip_inline_error_boundary(content, path)
            content = _ensure_default_export(content, path)
            logger.info(f"[generator] Generated {path} ({len(content)} chars)")
            yield GeneratedFile(path=path, content=content, scope="frontend")
            generated_paths.add(path)

        # Check if any files were missed — generate them individually
        for op in llm_ops:
            if op.path not in generated_paths:
                logger.warning(f"[generator] File {op.path} was missed in single call, generating individually")
                try:
                    result = await generate_file(op, spec, None, model_id, api_key, include_backend)
                    result.content = _strip_phantom_imports(result.content, planned_paths)
                    result.content = _strip_inline_error_boundary(result.content, op.path)
                    result.content = _ensure_default_export(result.content, op.path)
                    yield result
                except Exception as e:
                    logger.error(f"[generator] Failed to generate {op.path}: {e}")
                    yield GeneratedFile(path=op.path, content=f"// GENERATION ERROR: {e}", scope=op.scope)

    # 4. Generate backend files per-file (if any)
    for op in backend_ops:
        try:
            result = await generate_file(op, spec, None, model_id, api_key, include_backend)
            yield result
        except Exception as e:
            logger.error(f"[generator] Failed to generate {op.path}: {e}")
            yield GeneratedFile(path=op.path, content=f"// GENERATION ERROR: {e}", scope=op.scope)


async def _generate_per_file(
    ops: list[FileOperation],
    spec: AppSpec,
    model_id: str,
    api_key: str,
    include_backend: bool,
    planned_paths: set[str],
) -> AsyncGenerator[GeneratedFile, None]:
    """Fallback: generate files one at a time."""
    for op in ops:
        try:
            result = await generate_file(op, spec, None, model_id, api_key, include_backend)
            result.content = _strip_phantom_imports(result.content, planned_paths)
            result.content = _strip_inline_error_boundary(result.content, op.path)
            result.content = _ensure_default_export(result.content, op.path)
            yield result
        except Exception as e:
            logger.error(f"[generator] Failed to generate {op.path}: {e}")
            yield GeneratedFile(path=op.path, content=f"// GENERATION ERROR: {e}", scope=op.scope)


async def generate_all(
    plan: FilePlan,
    spec: AppSpec,
    read_file_fn,
    model_id: str,
    api_key: str,
    include_backend: bool = False,
) -> AsyncGenerator[GeneratedFile, None]:
    """Generate all files in the plan, yielding each as it's ready.

    Independent files (no depends_on) are generated in parallel batches of
    PARALLEL_LIMIT for speed. Dependent files run sequentially afterward.

    Args:
        plan: The file operation plan
        spec: The application spec
        read_file_fn: async fn(path) -> str|None, reads existing file content
        model_id: LLM model to use
        api_key: API key for LLM
    """
    sorted_ops = _topological_sort(plan.operations)
    planned_paths = {op.path for op in plan.operations}

    # Yield deletes immediately — no LLM needed
    for op in sorted_ops:
        if op.action == "delete":
            yield GeneratedFile(path=op.path, content="", scope=op.scope)

    gen_ops = [op for op in sorted_ops if op.action != "delete"]
    indep_ops = [op for op in gen_ops if not op.depends_on]
    dep_ops = [op for op in gen_ops if op.depends_on]

    # --- Parallel generation of independent files ---
    for i in range(0, len(indep_ops), PARALLEL_LIMIT):
        batch = indep_ops[i : i + PARALLEL_LIMIT]

        # Fetch existing content for "modify" ops in this batch (sequential — fast reads)
        existing_map: dict[str, Optional[str]] = {}
        for op in batch:
            if op.action == "modify":
                existing_map[op.path] = await read_file_fn(op.path)

        # Generate batch in parallel
        tasks = [
            generate_file(op, spec, existing_map.get(op.path), model_id, api_key, include_backend)
            for op in batch
        ]
        results = await asyncio.gather(*tasks, return_exceptions=True)

        for op, result in zip(batch, results):
            if isinstance(result, Exception):
                logger.error(f"[generator] Failed to generate {op.path}: {result}")
                yield GeneratedFile(
                    path=op.path,
                    content=f"// GENERATION ERROR: {result}",
                    scope=op.scope,
                )
            else:
                result.content = _strip_phantom_imports(result.content, planned_paths)
                result.content = _strip_inline_error_boundary(result.content, op.path)
                result.content = _ensure_default_export(result.content, op.path)
                logger.info(f"[generator] Generated {op.path} ({len(result.content)} chars)")
                yield result

    # --- Sequential generation of dependent files ---
    for op in dep_ops:
        existing = None
        if op.action == "modify":
            existing = await read_file_fn(op.path)
        try:
            generated = await generate_file(op, spec, existing, model_id, api_key, include_backend)
            generated.content = _strip_phantom_imports(generated.content, planned_paths)
            generated.content = _strip_inline_error_boundary(generated.content, op.path)
            generated.content = _ensure_default_export(generated.content, op.path)
            logger.info(f"[generator] Generated {op.path} ({len(generated.content)} chars)")
            yield generated
        except Exception as e:
            logger.error(f"[generator] Failed to generate {op.path}: {e}")
            yield GeneratedFile(
                path=op.path,
                content=f"// GENERATION ERROR: {e}",
                scope=op.scope,
            )


def _relevant_spec_subset(spec: AppSpec, op: FileOperation) -> str:
    """Extract only the spec parts relevant to this file operation."""
    # For type definitions, include all entities
    if op.path.endswith("types/index.ts") or op.path == "src/types/index.ts":
        return json.dumps(
            {"entities": [e.model_dump() for e in spec.entities]},
            indent=2,
        )

    # For page files, find matching screen + entity
    for screen in spec.screens:
        if screen.name in op.path:
            subset: dict = {"screen": screen.model_dump()}
            if screen.entity:
                entity = spec.get_entity(screen.entity)
                if entity:
                    subset["entity"] = entity.model_dump()
                # Include related entity endpoints
                subset["endpoints"] = [
                    ep.model_dump()
                    for ep in spec.api.endpoints
                    if ep.entity == screen.entity
                ]
            return json.dumps(subset, indent=2)

    # For handler/model files, find matching entity
    for entity in spec.entities:
        snake = _to_snake(entity.name)
        if snake in op.path:
            subset = {
                "entity": entity.model_dump(),
                "endpoints": [
                    ep.model_dump()
                    for ep in spec.api.endpoints
                    if ep.entity == entity.name
                ],
            }
            return json.dumps(subset, indent=2)

    # For layout, include all screens (for nav)
    if "layout" in op.path.lower() or "sidebar" in op.path.lower():
        return json.dumps(
            {"screens": [s.model_dump() for s in spec.screens]},
            indent=2,
        )

    # For migration files
    for entity in spec.entities:
        if entity.table in op.path:
            return json.dumps({"entity": entity.model_dump()}, indent=2)

    # Fallback: minimal spec
    return json.dumps({
        "project": spec.project.model_dump(),
        "entities": [e.name for e in spec.entities],
        "screens": [s.name for s in spec.screens],
    }, indent=2)


def _strip_fences(text: str) -> str:
    """Remove markdown code fences from LLM output."""
    text = text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        lines = lines[1:]  # Remove opening fence
        if lines and lines[-1].strip().startswith("```"):
            lines = lines[:-1]  # Remove closing fence
        text = "\n".join(lines)
    return text


def _ensure_default_export(content: str, path: str) -> str:
    """Ensure the file has a default export. LLM often uses named exports
    for Layout, pages, etc. but router.tsx imports them as default.

    Rules from generate_frontend.md:
    - Pages in src/pages/ MUST use export default
    - Layout component MUST use export default
    """
    import re

    needs_default = (
        path.startswith("src/pages/")
        or "layout" in path.lower()
        or "ErrorBoundary" in path
    )
    if not needs_default:
        return content

    # Already has default export
    if re.search(r'export\s+default\s+', content):
        return content

    # Find named export function/const and convert to default
    # Pattern: "export function Foo(" → "export default function Foo("
    content = re.sub(
        r'^(export)\s+(function\s+\w+)',
        r'export default \2',
        content,
        count=1,
        flags=re.MULTILINE,
    )
    # Pattern: "export const Foo =" → "const Foo =\n... export default Foo"
    if 'export default' not in content:
        m = re.search(r'^export\s+(?:const|let)\s+(\w+)\s*=', content, re.MULTILINE)
        if m:
            name = m.group(1)
            content = content.replace(f'export const {name}', f'const {name}', 1)
            content = content.rstrip() + f'\n\nexport default {name};\n'

    return content


def _strip_inline_error_boundary(content: str, path: str) -> str:
    """Remove inline <ErrorBoundary> usage from page components.

    ErrorBoundary is handled at the router level via errorElement.
    LLM often wraps page content in <ErrorBoundary> without importing it,
    causing runtime ReferenceError.
    """
    import re

    if not path.startswith("src/pages/"):
        return content

    # Remove <ErrorBoundary> and </ErrorBoundary> wrapper tags
    content = re.sub(r'\s*<ErrorBoundary>\s*\n?', '', content)
    content = re.sub(r'\s*</ErrorBoundary>\s*\n?', '', content)
    # Remove ErrorBoundary import if present
    content = re.sub(r'^import.*ErrorBoundary.*;\s*\n?', '', content, flags=re.MULTILINE)

    return content


# Packages that come with the template — never need installing
PREINSTALLED_PACKAGES = {
    "react", "react-dom", "react-router-dom",
    "tailwindcss", "@tailwindcss/vite", "tailwind-merge", "clsx",
    "lucide-react", "framer-motion", "sonner",
    "axios", "@tanstack/react-query", "zustand",
    "date-fns", "zod", "react-hook-form", "@hookform/resolvers",
    "recharts",
}


def extract_npm_imports(content: str) -> set[str]:
    """Extract npm package names imported in the given source code."""
    import re
    packages: set[str] = set()
    for line in content.split("\n"):
        m = re.match(r'^import\s+.*from\s+["\']([^"\'@./][^"\']*)["\'];?\s*$', line)
        if not m:
            m = re.match(r'^import\s+["\']([^"\'@./][^"\']*)["\'];?\s*$', line)
        if not m:
            # Also catch: const x = require("pkg")
            m = re.search(r'require\(["\']([^"\'@./][^"\']*)["\']', line)
        if m:
            pkg = m.group(1)
            base_pkg = pkg.split("/")[0]
            if pkg.startswith("@"):
                base_pkg = "/".join(pkg.split("/")[:2])
            packages.add(base_pkg)
    return packages


def collect_missing_packages(generated_contents: list[str]) -> list[str]:
    """Given a list of generated file contents, return packages that need installing."""
    all_imports: set[str] = set()
    for content in generated_contents:
        all_imports |= extract_npm_imports(content)
    missing = all_imports - PREINSTALLED_PACKAGES
    if missing:
        logger.info(f"[generator] Missing packages to install: {missing}")
    return sorted(missing)


def _strip_phantom_imports(content: str, planned_paths: set[str]) -> str:
    """Remove import lines that reference @/ paths not in the plan or known libs.

    The LLM often generates imports to files that don't exist (e.g.
    @/contexts/AuthContext when auth is disabled). This strips those lines
    to prevent build failures.
    """
    import re

    # Known safe @/ imports (UI components, libs that exist in the template)
    SAFE_PREFIXES = (
        "@/components/ui/",
        "@/lib/",
        "@/hooks/",
    )

    # Build a set of @/ paths that ARE in the plan
    plan_aliases = set()
    for p in planned_paths:
        if p.startswith("src/"):
            # src/contexts/AuthContext.tsx → @/contexts/AuthContext
            alias = "@/" + p[4:]  # strip "src/"
            alias = re.sub(r"\.tsx?$", "", alias)  # strip extension
            plan_aliases.add(alias)

    lines = content.split("\n")
    filtered = []
    for line in lines:
        # Match: import ... from "@/..."
        m = re.match(r'^import\s+.*from\s+["\'](@/[^"\']+)["\'];?\s*$', line)
        if m:
            import_path = m.group(1)
            # Allow safe prefixes (ui components, libs)
            if any(import_path.startswith(sp) for sp in SAFE_PREFIXES):
                filtered.append(line)
                continue
            # Allow if the imported path is in the plan
            if import_path in plan_aliases:
                filtered.append(line)
                continue
            # Strip this phantom import
            logger.warning(f"[generator] Stripped phantom import: {line.strip()}")
            continue
        filtered.append(line)

    return "\n".join(filtered)


def _topological_sort(operations: list[FileOperation]) -> list[FileOperation]:
    """Sort operations so dependencies come first."""
    # Simple: no-deps first, then deps. Not a full topo sort but works for
    # our shallow dependency graph.
    no_deps = [op for op in operations if not op.depends_on]
    with_deps = [op for op in operations if op.depends_on]
    return no_deps + with_deps


def _to_snake(name: str) -> str:
    """Convert PascalCase to snake_case."""
    import re
    return re.sub(r'(?<!^)(?=[A-Z])', '_', name).lower()
