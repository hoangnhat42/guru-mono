"""Keyword-triggered instruction file loading.

Mirrors Go's context_loader.go exactly: loads guru_core.txt and all
example/context files from disk at init, then matches keywords in user
messages to return relevant filenames and assembled content.

Optionally integrates with KnowledgeStore for DB-backed dynamic triggers
that supplement the static EXAMPLE_TRIGGERS and CONTEXT_TRIGGERS maps.
"""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING

import structlog

if TYPE_CHECKING:
    from src.knowledge.store import KnowledgeStore

logger = structlog.get_logger()

# ---------------------------------------------------------------------------
# Trigger maps -- ported verbatim from Go context_loader.go lines 23-49
# ---------------------------------------------------------------------------

EXAMPLE_TRIGGERS: dict[str, list[str]] = {
    "refactoring_examples.md": [
        "refactor", "reorganize", "restructure", "clean up", "cleanup",
        "optimize", "improve code", "split", "extract",
    ],
    "component_creation_examples.md": [
        "component", "create component", "new component", "build component",
        "react component", "ui element",
    ],
    "state_management_examples.md": [
        "state", "useState", "useReducer", "zustand", "redux", "store",
        "context", "state management",
    ],
    "error_handling_examples.md": [
        "error", "error handling", "try catch", "exception", "error boundary",
        "validation",
    ],
    "file_operations_examples.md": [
        "file", "read file", "write file", "create file", "delete file",
        "rename file", "move file",
    ],
    "ui_implementation_examples.md": [
        "ui", "design", "layout", "style", "css", "tailwind", "responsive",
        "animation", "theme",
    ],
    "dependency_management_examples.md": [
        "dependency", "package", "install", "npm", "bun add", "library",
        "module",
    ],
    "database_examples.md": [
        "database", "db", "schema", "migration", "sql", "query", "table",
        "model", "ensureSchema",
    ],
    "react_vite_examples.md": [
        "react", "vite", "jsx", "tsx", "hook", "useEffect", "useMemo",
        "react router",
    ],
    "backend_api_examples.md": [
        "api", "endpoint", "route", "backend", "server", "rest", "http",
        "request", "response", "gin", "golang", "go ",
    ],
    "golang_api_examples.md": [
        "golang", "go ", "gin", "go api", "go backend", "go server",
        "go route",
    ],
    "fullstack_saas_examples.md": [
        "app", "\u1ee9ng d\u1ee5ng", "qu\u1ea3n l\u00fd", "management",
        "saas", "crud", "full-stack", "fullstack", "h\u1ec7 th\u1ed1ng",
        "system", "s\u00e0n", "platform", "dashboard", "qu\u1ea3n l\u00ed",
        "order", "ecommerce", "e-commerce", "inventory", "kho",
    ],
}

CONTEXT_TRIGGERS: dict[str, list[str]] = {
    "shadcn_documentation.md": [
        "shadcn", "ui component", "component library", "button", "dialog",
        "form", "input", "select", "dropdown",
    ],
    "project_structure.md": [
        "structure", "project", "folder", "directory", "architecture",
        "organize", "layout",
    ],
    "common_errors.md": [
        "error", "bug", "fix", "issue", "problem", "debug", "troubleshoot",
        "not working",
    ],
    "package_information.md": [
        "package", "dependency", "library", "module", "install", "version",
    ],
    "vite_react_documentation.md": [
        "vite", "react", "hmr", "hot reload", "build", "dev server",
    ],
    "backend_api_documentation.md": [
        "api", "backend", "endpoint", "route", "server", "gin", "golang",
        "go ",
    ],
    "golang_api_documentation.md": [
        "golang", "go ", "gin", "go api", "go backend",
    ],
    "fullstack_saas_documentation.md": [
        "app", "\u1ee9ng d\u1ee5ng", "qu\u1ea3n l\u00fd", "management",
        "saas", "crud", "full-stack", "fullstack", "h\u1ec7 th\u1ed1ng",
        "system", "s\u00e0n", "platform", "qu\u1ea3n l\u00ed", "order",
        "ecommerce", "e-commerce", "inventory", "kho",
    ],
    "allowed_deps.md": [
        "dependency", "package", "install", "import", "library",
        "npm", "bun add", "add-dependency",
    ],
    "component_catalog.md": [
        "component", "ui", "button", "dialog", "form", "table",
        "card", "input", "select", "modal", "toast", "shadcn",
        "layout", "design", "giao diện", "màn hình",
    ],
    "security_rules.md": [
        "security", "auth", "authentication", "authorization", "jwt",
        "password", "login", "permission", "role", "cors", "rate limit",
        "sql injection", "xss", "validation", "encrypt", "bảo mật",
    ],
    "ir_schema.md": [
        "ir", "schema", "entity", "entities", "workflow",
        "quản lý", "management", "app", "ứng dụng", "hệ thống",
        "system", "crud", "saas", "crm", "inventory", "kho",
    ],
}


class InstructionLoader:
    """Loads instruction files at init and provides keyword matching.

    Behaviour matches Go's ContextLoader exactly: all files are read into
    memory at construction time, and ``analyze_user_request`` performs
    case-insensitive substring matching against the trigger maps.
    """

    def __init__(
        self,
        instructions_path: str,
        knowledge_store: KnowledgeStore | None = None,
    ) -> None:
        self._base = Path(instructions_path)
        self._knowledge_store = knowledge_store
        self._core: str = ""
        self._examples: dict[str, str] = {}
        self._context: dict[str, str] = {}
        self._load_all()

    # ------------------------------------------------------------------
    # Initialisation helpers
    # ------------------------------------------------------------------

    def _load_all(self) -> None:
        # Core instructions
        core_file = self._base / "guru_core.txt"
        if core_file.is_file():
            try:
                self._core = core_file.read_text(encoding="utf-8")
                logger.info(
                    "loaded_core_instructions", bytes=len(self._core)
                )
            except OSError as exc:
                logger.warning("core_instructions_read_error", error=str(exc))
        else:
            logger.warning("core_instructions_not_found", path=str(core_file))

        # Example files
        self._cache_directory(self._base / "examples", self._examples)
        logger.info("cached_example_files", count=len(self._examples))

        # Context files
        self._cache_directory(self._base / "context", self._context)
        logger.info("cached_context_files", count=len(self._context))

    def _cache_directory(self, directory: Path, dest: dict[str, str]) -> None:
        if not directory.is_dir():
            logger.warning("directory_not_found", path=str(directory))
            return
        for entry in directory.iterdir():
            if entry.is_dir():
                continue
            try:
                dest[entry.name] = entry.read_text(encoding="utf-8")
            except OSError as exc:
                logger.warning(
                    "file_read_error", file=entry.name, error=str(exc)
                )

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def load_core_instructions(self) -> str:
        """Return the cached core instruction text."""
        return self._core

    def analyze_user_request(
        self, message: str
    ) -> tuple[list[str], list[str]]:
        """Inspect *message* for keywords and return matched filenames.

        Returns ``(example_filenames, context_filenames)``.  Uses
        case-insensitive substring matching, matching Go behaviour exactly.
        """
        lower = message.lower()
        examples: list[str] = []
        context: list[str] = []

        for filename, keywords in EXAMPLE_TRIGGERS.items():
            if filename not in self._examples:
                continue
            for kw in keywords:
                if kw in lower:
                    examples.append(filename)
                    break

        for filename, keywords in CONTEXT_TRIGGERS.items():
            if filename not in self._context:
                continue
            for kw in keywords:
                if kw in lower:
                    context.append(filename)
                    break

        return examples, context

    async def analyze_user_request_with_db(
        self, message: str
    ) -> tuple[list[str], list[str]]:
        """Like analyze_user_request but also checks DB-backed triggers.

        Static triggers (EXAMPLE_TRIGGERS, CONTEXT_TRIGGERS) are checked first.
        DB triggers are checked second, with max 3 keyword-matched docs total.
        """
        examples, context = self.analyze_user_request(message)

        if self._knowledge_store is None:
            return examples, context

        try:
            db_triggers = await self._knowledge_store.load_keyword_triggers()
        except Exception:
            logger.warning("db_trigger_load_failed", exc_info=True)
            return examples, context

        lower = message.lower()
        total_matched = len(examples) + len(context)

        for trigger in db_triggers:
            if total_matched >= 3:  # MAX_KEYWORD_DOCS
                break
            for kw in trigger.keywords:
                if kw.lower() in lower:
                    # Store content in appropriate cache for load_examples/load_context
                    if trigger.trigger_type == "example":
                        self._examples[trigger.filename] = trigger.content
                        examples.append(trigger.filename)
                    else:
                        self._context[trigger.filename] = trigger.content
                        context.append(trigger.filename)
                    total_matched += 1
                    break

        return examples, context

    def load_examples(self, filenames: list[str]) -> str:
        """Concatenate named example file contents with headers."""
        if not filenames:
            return ""
        parts: list[str] = ["\n--- RELEVANT EXAMPLES ---\n"]
        for name in filenames:
            content = self._examples.get(name)
            if content is None:
                continue
            parts.append(f"\n## {name}\n{content}\n")
        return "".join(parts)

    def load_context(self, filenames: list[str]) -> str:
        """Concatenate named context file contents with headers."""
        if not filenames:
            return ""
        parts: list[str] = ["\n--- RELEVANT CONTEXT ---\n"]
        for name in filenames:
            content = self._context.get(name)
            if content is None:
                continue
            parts.append(f"\n## {name}\n{content}\n")
        return "".join(parts)
