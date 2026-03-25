"""PromptLoader — builds the GURU system prompt from static files + dynamic context."""

from __future__ import annotations

import os
from functools import cached_property
from pathlib import Path
from typing import Optional


class PromptLoader:
    """Loads and assembles the GURU AI system prompt.

    The *core* prompt (guru_core.txt + static context files) is cached on first
    access.  ``build_system_prompt()`` appends dynamic, per-request sections on
    top of the core prompt.
    """

    TOOL_USAGE_SECTION = """\

## TOOL USAGE
- write_file(file_path, content) — Write a complete NEW file or fully rewrite
- edit_file(file_path, old_content, new_content) — Edit SPECIFIC part (token-saver)
- read_file(file_path) — Read existing file before modifying
- list_files() — See project file structure
- exec_command(command, scope) — Run shell command
- add_dependency(package, scope) — Add package
- complete_phase(phase_key, summary) — Mark phase done
- search_knowledge(query) — Search uploaded documents

## EDITING RULES
- For NEW files: use write_file with complete content
- For SMALL changes (< 20 lines): use edit_file (5-10x cheaper)
- For LARGE rewrites (> 50%): use write_file
- ALWAYS read_file before edit_file
- old_content must match EXACTLY

## FILE WRITE RULES
- Write ALL files needed in your response
- If App.tsx imports @/pages/Dashboard, you MUST write src/pages/Dashboard.tsx too

## IMAGE/SCREENSHOT INPUT
When user sends image: analyze design, recreate with shadcn/ui + Tailwind

## CONTEXT MANAGEMENT
- Use list_files() FIRST (cheap, ~1K tokens)
- read_file() ONLY files you need to modify
- "Read one, apply to many" — read 1 page as pattern, create many from it
"""

    KEYWORD_MAP: dict[str, list[str]] = {
        "backend": ["context/backend_api_documentation.md", "context/golang_api_documentation.md"],
        "go ": ["context/golang_api_documentation.md"],
        "golang": ["context/golang_api_documentation.md"],
        "database": ["context/backend_api_documentation.md"],
        "postgres": ["context/backend_api_documentation.md"],
        "component": ["context/component_catalog.md", "examples/component_creation_examples.md"],
        "shadcn": ["context/shadcn_documentation.md"],
        "ui": ["context/component_catalog.md"],
        "error": ["context/common_errors.md"],
        "lỗi": ["context/common_errors.md"],
        "saas": ["context/fullstack_saas_documentation.md", "examples/fullstack_saas_examples.md"],
        "fullstack": ["context/fullstack_saas_documentation.md", "examples/fullstack_saas_examples.md"],
        "full-stack": ["context/fullstack_saas_documentation.md", "examples/fullstack_saas_examples.md"],
        "vite": ["context/vite_react_documentation.md"],
        "route": ["context/vite_react_documentation.md"],
        "refactor": ["examples/refactoring_examples.md"],
        "form": ["examples/component_creation_examples.md"],
        "table": ["examples/component_creation_examples.md"],
        "state": ["examples/state_management_examples.md"],
        "zustand": ["examples/state_management_examples.md"],
        "query": ["examples/state_management_examples.md"],
        "crud": ["examples/backend_api_examples.md", "examples/golang_api_examples.md"],
        "api": ["examples/backend_api_examples.md"],
    }

    def __init__(self, instructions_dir: Optional[str] = None) -> None:
        self.instructions_dir = Path(
            instructions_dir or os.getenv("INSTRUCTIONS_DIR", "/app/instructions")
        )

    # ------------------------------------------------------------------
    # Core prompt (cached, loaded once)
    # ------------------------------------------------------------------

    @cached_property
    def core_prompt(self) -> str:
        """Load guru_core.txt + static context files (allowed_deps, security_rules)."""
        parts: list[str] = []

        # Main instruction file
        core_path = self.instructions_dir / "guru_core.txt"
        if core_path.exists():
            parts.append(core_path.read_text(encoding="utf-8"))

        # Static context appendices
        for rel in ("context/allowed_deps.md", "context/security_rules.md"):
            path = self.instructions_dir / rel
            if path.exists():
                parts.append(path.read_text(encoding="utf-8"))

        return "\n\n".join(parts)

    # ------------------------------------------------------------------
    # Dynamic system prompt
    # ------------------------------------------------------------------

    def build_system_prompt(
        self,
        *,
        file_tree: Optional[str] = None,
        backend_status: Optional[str] = None,
        active_phase: Optional[str] = None,
        phase_list: Optional[str] = None,
        spec_context: Optional[str] = None,
        knowledge_context: Optional[str] = None,
        extra_context: Optional[str] = None,
    ) -> str:
        """Assemble the full system prompt with dynamic sections."""
        sections: list[str] = [self.core_prompt]

        if spec_context:
            sections.append(spec_context)
        if file_tree:
            sections.append(f"## CURRENT PROJECT FILES\n{file_tree}")
        if backend_status:
            sections.append(f"## BACKEND STATUS\n{backend_status}")
        if active_phase:
            sections.append(f"## ACTIVE PHASE\n{active_phase}")
        if phase_list:
            sections.append(f"## ALL PHASES\n{phase_list}")
        if knowledge_context:
            sections.append(f"## PROJECT KNOWLEDGE BASE\n{knowledge_context}")
        if extra_context:
            sections.append(extra_context)

        sections.append(self.TOOL_USAGE_SECTION)

        return "\n\n".join(sections)

    # ------------------------------------------------------------------
    # Step-based prompt loading (for pipeline)
    # ------------------------------------------------------------------

    def load_step_prompt(self, step_name: str) -> str:
        """Load a pipeline step prompt from instructions/steps/{step_name}.md"""
        path = self.instructions_dir / "steps" / f"{step_name}.md"
        if path.exists():
            return path.read_text(encoding="utf-8")
        return ""

    def load_shared_context(self, name: str) -> str:
        """Load a shared context file from instructions/shared/{name}.md"""
        path = self.instructions_dir / "shared" / f"{name}.md"
        if path.exists():
            return path.read_text(encoding="utf-8")
        return ""

    def build_step_prompt(self, step_name: str, shared: list[str] | None = None) -> str:
        """Build a complete prompt for a pipeline step.

        Combines the step-specific prompt with shared context files.
        Example: build_step_prompt("classify", ["tech_stack"])
        """
        parts = [self.load_step_prompt(step_name)]
        for name in (shared or []):
            ctx = self.load_shared_context(name)
            if ctx:
                parts.append(ctx)
        return "\n\n".join(p for p in parts if p)

    # ------------------------------------------------------------------
    # Keyword-based context loading
    # ------------------------------------------------------------------

    def get_keyword_context(self, message: str) -> str:
        """Load additional context files whose keywords appear in *message*."""
        message_lower = message.lower()
        seen: set[str] = set()
        parts: list[str] = []

        for keyword, rel_paths in self.KEYWORD_MAP.items():
            if keyword in message_lower:
                for rel in rel_paths:
                    if rel in seen:
                        continue
                    seen.add(rel)
                    path = self.instructions_dir / rel
                    if path.exists():
                        parts.append(path.read_text(encoding="utf-8"))

        return "\n\n".join(parts)
