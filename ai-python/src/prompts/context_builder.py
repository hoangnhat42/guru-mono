"""Context-aware system prompt builder with parallel fetching and TTL cache.

Mirrors Go's buildIntelligentSystemPrompt exactly: assembles core instructions,
keyword-matched examples/context, file tree, smart file contents, backend status,
phase context, and knowledge base documents into a single system prompt.

Project context is cached with a 30-second TTL keyed by container_id.
Keyword-matched content is computed per-request (NOT cached).
"""

from __future__ import annotations

import asyncio
import time
from typing import TYPE_CHECKING

from cachetools import TTLCache
import structlog

if TYPE_CHECKING:
    from src.knowledge.memory import AgentMemoryStore
    from src.knowledge.store import KnowledgeStore

from src.clients.backend_go import BackendGoClient
from src.prompts.constants import (
    CONTEXT_CACHE_TTL,
    FORBIDDEN_PATTERNS,
    MAX_CONTEXT_CACHE_ITEMS,
    MAX_CONTEXT_CHARS,
    MAX_FILE_TREE_CHARS,
    MAX_SINGLE_FILE_CHARS,
    PRIORITY_FILES,
)
from src.prompts.instruction_loader import InstructionLoader

logger = structlog.get_logger()

# Default phase text when no phases are defined -- matches Go exactly.
_NO_PHASES_DEFAULT = (
    'No phases defined yet. You MUST start with Business Analysis:\n'
    '1. Output a <guru-plan> tag FIRST (creates the phase pipeline)\n'
    '2. Output your structured BA analysis (entities, pages, features, user flows)\n'
    '3. Emit <guru-phase-complete key="ba" summary="..."/>\n'
    '4. Ask the user 1-2 questions to confirm the plan before proceeding\n'
    '\n'
    'CRITICAL: Do NOT generate any code (<guru-write> tags) in this phase.\n'
    'CRITICAL: Do NOT say "Frontend is ready!" — you have not written any code yet.\n'
    'CRITICAL: <guru-plan> MUST come BEFORE <guru-phase-complete> in your response.'
)


class ContextBuilder:
    """Orchestrates parallel backend-go fetches, caching, and prompt assembly."""

    def __init__(
        self,
        backend: BackendGoClient,
        loader: InstructionLoader,
        knowledge_store: KnowledgeStore | None = None,
        memory_store: AgentMemoryStore | None = None,
    ) -> None:
        self._backend = backend
        self._loader = loader
        self._knowledge_store = knowledge_store
        self._memory_store = memory_store
        self._cache: TTLCache = TTLCache(
            maxsize=MAX_CONTEXT_CACHE_ITEMS, ttl=CONTEXT_CACHE_TTL
        )

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    async def build_system_prompt(
        self,
        container_id: str,
        user_message: str,
        auth_token: str = "",
    ) -> str:
        """Build a complete system prompt for the given container and message.

        Keyword matching is per-request (NOT cached).
        Project context (file tree, files, status, phases, KB) is cached with TTL.
        Assembly order matches Go exactly:
          core -> examples -> context -> file tree -> file contents -> backend status -> phases -> KB
        """
        t0 = time.monotonic()

        # Per-request: keyword matching (async when KnowledgeStore available)
        core = self._loader.load_core_instructions()
        if self._knowledge_store is not None:
            examples, ctx_files = await self._loader.analyze_user_request_with_db(user_message)
        else:
            examples, ctx_files = self._loader.analyze_user_request(user_message)
        example_text = self._loader.load_examples(examples)
        context_text = self._loader.load_context(ctx_files)

        # Per-request: agent memory
        memory_text = ""
        if self._memory_store is not None:
            memory_text = await self._build_agent_memory(container_id)

        # Per-request: RAG knowledge retrieval
        rag_text = ""
        if self._knowledge_store is not None:
            rag_text = await self._build_rag_context(user_message)

        # Cached: project context
        project_ctx_was_cached = True
        project_ctx = self._cache.get(container_id)
        if project_ctx is None:
            project_ctx_was_cached = False
            project_ctx = await self._build_project_context(container_id, auth_token)
            self._cache[container_id] = project_ctx

        # Inject IR contracts for code generation phases
        contract_ctx = ""
        if self._backend is not None:
            try:
                from src.ir.store import IRStore
                ir_store = IRStore(self._backend)
                contract_ctx = await ir_store.load_contract_context(container_id, auth_token)
            except Exception:
                logger.warning("contract_context_load_failed", exc_info=True)

        elapsed_ms = int((time.monotonic() - t0) * 1000)
        logger.info(
            "context_built",
            container_id=container_id,
            cached=project_ctx_was_cached,
            examples=len(examples),
            context_files=len(ctx_files),
            has_rag=bool(rag_text),
            has_memory=bool(memory_text),
            has_contracts=bool(contract_ctx),
            elapsed_ms=elapsed_ms,
        )

        # Assemble: core + memory + examples + context + project_ctx + contracts + rag
        return core + memory_text + example_text + context_text + project_ctx + contract_ctx + rag_text

    def invalidate(self, container_id: str) -> None:
        """Remove cached project context for a container."""
        self._cache.pop(container_id, None)

    # ------------------------------------------------------------------
    # Agent memory
    # ------------------------------------------------------------------

    async def _build_agent_memory(self, container_id: str) -> str:
        """Load persisted agent memory for the container."""
        try:
            entries = await self._memory_store.load(container_id)
            if not entries:
                return ""
            parts = ["\n--- AGENT MEMORY ---\n"]
            current_category = ""
            for entry in entries:
                if entry.category != current_category:
                    current_category = entry.category
                    parts.append(f"\n## {current_category.replace('_', ' ').title()}\n")
                parts.append(f"- **{entry.key}**: {entry.content}\n")
            return "".join(parts)
        except Exception:
            logger.warning("agent_memory_load_failed", container_id=container_id, exc_info=True)
            return ""

    # ------------------------------------------------------------------
    # RAG knowledge retrieval
    # ------------------------------------------------------------------

    async def _build_rag_context(self, query: str) -> str:
        """Retrieve relevant knowledge chunks via embedding similarity search."""
        try:
            results = await self._knowledge_store.search_similar(query)
            if not results:
                return ""
            parts = ["\n--- RAG KNOWLEDGE ---\n"]
            for result in results:
                parts.append(
                    f"\n[similarity: {result.similarity:.2f}]\n{result.chunk.content}\n"
                )
            return "".join(parts)
        except Exception:
            logger.warning("rag_search_failed", exc_info=True)
            return ""

    # ------------------------------------------------------------------
    # Project context (cached as a single string)
    # ------------------------------------------------------------------

    async def _build_project_context(
        self, container_id: str, auth_token: str = ""
    ) -> str:
        """Fetch all project data in parallel and assemble context sections."""
        file_tree, backend_status, phases, documents = await asyncio.gather(
            self._backend.get_file_tree(container_id, auth_token),
            self._backend.get_backend_status(container_id, auth_token),
            self._backend.get_phases(container_id, auth_token),
            self._backend.get_documents(container_id, auth_token),
            return_exceptions=True,
        )

        # Handle exceptions -- fall back to empty defaults
        if isinstance(file_tree, BaseException):
            logger.warning("context_fetch_error", field="file_tree", error=str(file_tree))
            file_tree = []
        if isinstance(backend_status, BaseException):
            logger.warning("context_fetch_error", field="backend_status", error=str(backend_status))
            backend_status = {}
        if isinstance(phases, BaseException):
            logger.warning("context_fetch_error", field="phases", error=str(phases))
            phases = []
        if isinstance(documents, BaseException):
            logger.warning("context_fetch_error", field="documents", error=str(documents))
            documents = []

        parts: list[str] = []

        # File tree
        tree_str = self._build_file_tree_string(file_tree)
        if tree_str:
            parts.append("\n--- PROJECT FILE TREE ---\n")
            parts.append(tree_str)
            parts.append("\n")

        # Smart file contents
        file_contents = await self._build_smart_context(container_id, file_tree, auth_token)
        if file_contents:
            parts.append("\n--- PROJECT FILE CONTENTS ---\n")
            parts.append(file_contents)
            parts.append("\n")

        # Backend status
        status_str = self._build_backend_status_string(backend_status)
        if status_str:
            parts.append("\n--- BACKEND STATUS ---\n")
            parts.append(status_str)
            parts.append("\n")

        # Phase context
        phase_str = self._build_phase_context_string(phases)
        if phase_str:
            parts.append("\n--- CURRENT PHASE ---\n")
            parts.append(phase_str)
            parts.append("\n")

        # Knowledge base
        kb_str = self._build_knowledge_base_string(documents)
        if kb_str:
            parts.append("\n--- KNOWLEDGE BASE ---\n")
            parts.append(kb_str)
            parts.append("\n")

        return "".join(parts)

    # ------------------------------------------------------------------
    # Section builders
    # ------------------------------------------------------------------

    def _build_file_tree_string(self, file_tree: list[dict]) -> str:
        """Recursive text representation of file tree, capped at MAX_FILE_TREE_CHARS."""
        parts: list[str] = []
        total_len = 0
        truncated = False

        def walk(items: list[dict], indent: str) -> None:
            nonlocal total_len, truncated
            if truncated:
                return
            for item in items:
                if truncated:
                    return
                path = item.get("path", "")
                if self._is_forbidden(path):
                    continue
                name = item.get("name", "")
                if item.get("type") == "directory":
                    line = f"{indent}{name}/\n"
                    if total_len + len(line) > MAX_FILE_TREE_CHARS:
                        parts.append("... (truncated)\n")
                        truncated = True
                        return
                    parts.append(line)
                    total_len += len(line)
                    walk(item.get("children", []), indent + "  ")
                else:
                    line = f"{indent}{name}\n"
                    if total_len + len(line) > MAX_FILE_TREE_CHARS:
                        parts.append("... (truncated)\n")
                        truncated = True
                        return
                    parts.append(line)
                    total_len += len(line)

        walk(file_tree, "")
        return "".join(parts)

    async def _build_smart_context(
        self, container_id: str, file_tree: list[dict], auth_token: str = ""
    ) -> str:
        """Read project files with priority ordering, capped at MAX_CONTEXT_CHARS."""
        # Flatten tree into file paths
        all_files: list[str] = []

        def flatten(items: list[dict]) -> None:
            for item in items:
                if item.get("type") == "file" and not self._is_forbidden(item.get("path", "")):
                    all_files.append(item["path"])
                if item.get("type") == "directory":
                    flatten(item.get("children", []))

        flatten(file_tree)

        # Sort: priority files first (by PRIORITY_FILES index), then alphabetically.
        # Matches Go's sort.SliceStable logic exactly.
        priority_set: dict[str, int] = {p: i for i, p in enumerate(PRIORITY_FILES)}

        def sort_key(path: str) -> tuple[int, int, str]:
            idx = priority_set.get(path)
            if idx is not None:
                return (0, idx, path)
            return (1, 0, path)

        all_files.sort(key=sort_key)

        if not all_files:
            return ""

        # Fetch all file contents in parallel
        tasks = [
            self._backend.get_file_content(container_id, fp, auth_token)
            for fp in all_files
        ]
        contents = await asyncio.gather(*tasks, return_exceptions=True)

        # Build context string
        parts: list[str] = []
        total_chars = 0

        for file_path, content in zip(all_files, contents):
            if total_chars >= MAX_CONTEXT_CHARS:
                break
            if isinstance(content, BaseException):
                continue
            if not content:
                continue

            # Truncate individual files
            if len(content) > MAX_SINGLE_FILE_CHARS:
                content = content[:MAX_SINGLE_FILE_CHARS] + "\n... (truncated)"

            entry = f"\n### {file_path}\n```\n{content}\n```\n"
            if total_chars + len(entry) > MAX_CONTEXT_CHARS:
                break

            parts.append(entry)
            total_chars += len(entry)

        return "".join(parts)

    def _build_backend_status_string(self, status: dict) -> str:
        """Format backend status for prompt."""
        if not status:
            return ""
        return f"Backend status: {status.get('status', 'unknown')}"

    def _build_phase_context_string(self, phases: list[dict]) -> str:
        """Format phase pipeline context, matching Go buildPhaseContext."""
        if not phases:
            return _NO_PHASES_DEFAULT

        current = None
        completed: list[str] = []
        remaining: list[str] = []

        for phase in phases:
            status = phase.get("status", "")
            key = phase.get("phase_key", phase.get("phaseKey", ""))
            if status == "completed":
                completed.append(key)
            elif status == "in_progress":
                current = phase
            elif status == "locked":
                remaining.append(key)

        if current is None:
            return "All phases completed. Respond to user requests normally."

        current_key = current.get("phase_key", current.get("phaseKey", ""))
        current_label = current.get("phase_label", current.get("phaseLabel", ""))
        current_order = current.get("phase_order", current.get("phaseOrder", 0))
        total = len(phases)
        auto_advance = current.get("auto_advance", current.get("autoAdvance", False))

        result = f'Active phase: {current_key} \u2014 "{current_label}" (Phase {current_order} of {total})\n'
        if completed:
            result += f"Completed: {', '.join(completed)}\n"
        if remaining:
            result += f"Remaining: {', '.join(remaining)}\n"

        # Phase-specific instructions
        phase_instructions = {
            "ba": (
                '\nFOCUS: Analyze requirements. Identify entities, pages, features, user flows.\n'
                'Output a structured IR (Intermediate Representation) JSON inside <guru-ir> tags.\n'
                'The IR must include: entities (with fields), screens, workflows, roles, permissions.\n'
                'See the ir_schema context file for the exact JSON format.\n'
                'Do NOT generate any code (<guru-write> tags) in this phase — analysis ONLY.\n'
                'Do NOT say "Frontend is ready!" — no code has been written yet.\n'
                'After the <guru-ir> output, explain the plan in plain language and ask the user to confirm.\n'
                'When done, emit <guru-phase-complete key="ba" summary="..."/>'
            ),
            "design_frontend": (
                '\nFOCUS: Generate ONLY React/TypeScript frontend code using <guru-write> tags. Do NOT write backend/Go code.\n'
                'You MUST write ALL files (App.tsx, router, pages, components) in a SINGLE response.\n'
                'After generating all code, say: "Frontend is ready! When you want to add a backend with database persistence, just let me know."\n'
                'When done, emit <guru-phase-complete key="design_frontend" summary="..."/>'
            ),
            "backend": (
                '\nFOCUS: Generate Go backend code (backend/main.go) AND update frontend pages to use real API calls.\n'
                'You MUST do BOTH:\n'
                '1. Write backend/main.go with full CRUD handlers for all entities\n'
                '2. Rewrite ALL frontend pages to use useQuery/useMutation with api.get/api.post/api.put/api.delete\n'
                '   Replace local useState with React Query hooks that fetch from the backend API.\n'
                '   Every list page must useQuery to load data. Every form must useMutation to save.\n'
                '   Dashboard must fetch stats from /api/dashboard/stats endpoint.\n'
                'When done, emit <guru-phase-complete key="backend" summary="..."/>'
            ),
            "testing": (
                '\nFOCUS: Verify integration. Check API endpoints match frontend calls. Fix any mismatches.\n'
                'When done, emit <guru-phase-complete key="testing" summary="..."/>'
            ),
            "deploy": (
                '\nFOCUS: Ensure app is ready for production. Final checks and optimizations.\n'
                'When done, emit <guru-phase-complete key="deploy" summary="..."/>'
            ),
        }

        if current_key in phase_instructions:
            result += phase_instructions[current_key]
        else:
            result += f'\nFOCUS: Complete the "{current_label}" phase. When done, emit <guru-phase-complete key="{current_key}" summary="..."/>\n'

        if not auto_advance:
            result += "\nNOTE: This phase requires user approval. After you generate code, wait for user to click 'Mark as Done' before proceeding to next phase."

        return result

    def _build_knowledge_base_string(self, documents: list[dict]) -> str:
        """Concatenate knowledge base document contents."""
        if not documents:
            return ""
        parts: list[str] = []
        for doc in documents:
            name = doc.get("name", "unknown")
            content = doc.get("contentText", doc.get("content", doc.get("text", "")))
            if content:
                parts.append(f"### Document: {name}\n{content}")
        return "\n".join(parts)

    @staticmethod
    def _is_forbidden(path: str) -> bool:
        """Return True if path matches any forbidden pattern."""
        return any(pattern in path for pattern in FORBIDDEN_PATTERNS)
