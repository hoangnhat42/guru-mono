# Phase 4: Context & Prompt Engine - Research

**Researched:** 2026-03-18
**Domain:** Context-aware system prompt assembly, caching, keyword-triggered instruction loading
**Confidence:** HIGH

## Summary

Phase 4 migrates the Go backend's context building and keyword-triggered instruction loading into ai-python. The Go code in `llm.go` (`buildIntelligentSystemPrompt`) and `context_loader.go` reveals a well-defined pattern: (1) load core instructions from disk, (2) keyword-match user messages against trigger maps to select examples/context files, (3) fetch file tree and file contents from the container filesystem, (4) fetch backend status and phase pipeline state from the DB, (5) concatenate everything into a system prompt, and (6) cache the result with a 30-second TTL keyed by container ID.

The critical difference for ai-python is that it cannot access container filesystems or the database directly. Instead, it must call backend-go's existing HTTP endpoints (`/:containerId/file-tree`, `/:containerId/file`, `/:containerId/backend/status`, `/:containerId/phases`, `/:containerId/documents`) to fetch the same data. The instruction files (core instructions, examples, context) can be mounted into the ai-python container via a Docker volume or copied at build time, since they live at `backend-go/instructions/` and are read-only static content.

**Primary recommendation:** Build a `ContextBuilder` class in `src/prompts/context_builder.py` that fetches data from backend-go in parallel via `asyncio.gather`, an `InstructionLoader` class in `src/prompts/instruction_loader.py` that mirrors Go's `ContextLoader` exactly (same trigger maps, same keyword matching), and a TTL cache decorator using `cachetools.TTLCache` keyed by `container_id`.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| LLM-01 | AI service builds context-aware system prompts with file tree, project contents, backend status, and phase context | Go code fully documents prompt assembly order: core instructions -> keyword examples/context -> file tree -> file contents -> backend status -> phase context -> knowledge base. Backend-go HTTP endpoints exist for all data sources. |
| LLM-02 | AI service caches context with 30-second TTL and invalidates on file changes | Go code uses `contextCacheEntry` with `ContextCacheTTL = 30 * time.Second`, keyed by containerID. Cache invalidation called after guru-tag command execution. Python equivalent: `cachetools.TTLCache` or manual dict with timestamp checks. |
| LLM-06 | AI service loads keyword-triggered instruction files to enrich context | Go `context_loader.go` has complete `exampleTriggers` and `contextTriggers` maps with all keywords. Files loaded from `instructions/` directory at startup, matched via case-insensitive `strings.Contains`. |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| httpx | >=0.28 | Async HTTP client for backend-go calls | Already in project deps, supports async/await natively |
| cachetools | >=5.5 | TTLCache for context caching | Lightweight, well-tested, exact TTL semantics needed |
| pydantic | >=2.10 | Response model validation for backend-go responses | Already in project deps |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| structlog | >=24.4 | Logging for context build timing | Already in project, used for `[llm-timing]` style logs |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| cachetools.TTLCache | Manual dict + timestamp | Manual approach works but cachetools handles eviction, max size, thread safety |
| httpx | aiohttp | httpx already in deps, cleaner API, no reason to switch |

**Installation:**
```bash
pip install cachetools>=5.5
```

Only `cachetools` is new. Everything else is already in `pyproject.toml`.

## Architecture Patterns

### Recommended Project Structure
```
ai-python/src/
├── prompts/
│   ├── __init__.py
│   ├── context_builder.py     # ContextBuilder class - orchestrates parallel fetches + assembly
│   ├── instruction_loader.py  # InstructionLoader class - keyword matching, file caching
│   └── templates/
│       └── (future prompt templates)
├── clients/
│   ├── __init__.py
│   └── backend_go.py          # BackendGoClient - typed HTTP client for backend-go
└── llm/
    └── pipeline.py            # Updated to use ContextBuilder instead of hardcoded prompt
```

### Pattern 1: BackendGoClient (HTTP Client for backend-go)

**What:** A typed async HTTP client that wraps all backend-go API calls with proper error handling and response parsing.

**When to use:** Every time ai-python needs data from backend-go.

**Why:** The Go code directly accesses filesystem and DB. ai-python must go through HTTP. A dedicated client centralizes auth headers, base URL, error handling, and response parsing.

```python
import httpx
from src.config import get_settings

class BackendGoClient:
    """Typed async client for backend-go container/project APIs."""

    def __init__(self, http_client: httpx.AsyncClient) -> None:
        self._client = http_client
        self._base_url = get_settings().backend_go_url.rstrip("/")

    async def get_file_tree(self, container_id: str) -> list[dict]:
        """GET /:containerId/file-tree"""
        resp = await self._client.get(
            f"{self._base_url}/containers/{container_id}/file-tree"
        )
        if resp.status_code != 200:
            return []
        return resp.json().get("data", [])

    async def get_file_content(self, container_id: str, file_path: str) -> str:
        """GET /:containerId/file?path=<file_path>"""
        resp = await self._client.get(
            f"{self._base_url}/containers/{container_id}/file",
            params={"path": file_path},
        )
        if resp.status_code != 200:
            return ""
        return resp.json().get("data", {}).get("content", "")

    async def get_backend_status(self, container_id: str) -> dict:
        """GET /:containerId/backend/status"""
        resp = await self._client.get(
            f"{self._base_url}/containers/{container_id}/backend/status"
        )
        if resp.status_code != 200:
            return {}
        return resp.json().get("data", {})

    async def get_phases(self, container_id: str) -> list[dict]:
        """GET /:containerId/phases"""
        resp = await self._client.get(
            f"{self._base_url}/containers/{container_id}/phases"
        )
        if resp.status_code != 200:
            return []
        return resp.json().get("data", [])

    async def get_documents(self, container_id: str) -> list[dict]:
        """GET /:containerId/documents"""
        resp = await self._client.get(
            f"{self._base_url}/containers/{container_id}/documents"
        )
        if resp.status_code != 200:
            return []
        return resp.json().get("data", [])
```

**Key insight:** Backend-go routes are at `/containers/:containerId/*` (see `routes/containers.go` line 31-63). These are auth-protected routes. ai-python calls will need to forward the auth headers from the original request or use an internal service-to-service mechanism. The current Go code in `llm.go` calls `services.GetFileTree(containerID)` directly (in-process), so there is no internal API yet. **This means ai-python either needs: (a) new internal/unauthenticated endpoints on backend-go, or (b) to forward the user's auth token.** The architecture doc already specified `/internal/` prefix endpoints. This is a prerequisite task.

### Pattern 2: Parallel Context Fetching with asyncio.gather

**What:** Fetch all backend-go data sources concurrently, not sequentially.

**When to use:** Every `build_system_prompt` call.

**Why:** The Go code calls `GetFileTree`, `buildSmartContext`, `getBackendStatus`, `buildPhaseContext`, `buildKnowledgeBaseContext` sequentially (they're all synchronous in Go). In Python async, we can parallelize these calls for better latency.

```python
import asyncio

async def _fetch_all_context(self, container_id: str) -> tuple:
    return await asyncio.gather(
        self._backend.get_file_tree(container_id),
        self._backend.get_backend_status(container_id),
        self._backend.get_phases(container_id),
        self._backend.get_documents(container_id),
        return_exceptions=True,
    )
```

### Pattern 3: InstructionLoader (mirrors Go ContextLoader exactly)

**What:** Load instruction files from disk at startup into memory. Provide keyword matching against user messages to select relevant examples and context.

**When to use:** At service startup (load once) and on every request (keyword match).

**Critical detail from Go code:**
- Directory structure: `instructions/guru_core.txt`, `instructions/examples/*.md`, `instructions/context/*.md`
- 13 example trigger maps and 8 context trigger maps (exact maps in `context_loader.go` lines 23-49)
- Matching is case-insensitive `strings.Contains(lower, keyword)` -- first keyword match wins per file
- Core instructions file is ~29KB (`guru_core.txt`)

### Pattern 4: System Prompt Assembly Order (from Go `buildIntelligentSystemPrompt`)

The Go code assembles the system prompt in this exact order (lines 731-823 of `llm.go`):

```
1. Core instructions (guru_core.txt)
2. Keyword-matched examples (--- RELEVANT EXAMPLES ---)
3. Keyword-matched context (--- RELEVANT CONTEXT ---)
4. File tree (--- PROJECT FILE TREE ---)
5. Smart file contents (--- PROJECT FILE CONTENTS ---)
6. Backend status (--- BACKEND STATUS ---)
7. Phase pipeline (--- CURRENT PHASE ---)
8. Knowledge base documents (--- KNOWLEDGE BASE ---)
```

This order MUST be preserved in the Python implementation.

### Pattern 5: Smart Context Building (file content selection)

From Go `buildSmartContext` (lines 875-946):
- Flatten file tree to list of file paths
- Filter out forbidden patterns (26 patterns including `node_modules`, `.next`, `.git`, etc.)
- Sort: priority files first (17 priority files like `src/App.tsx`, `package.json`, etc.), then alphabetically
- Read files up to `MaxContextChars` (30,000 chars total)
- Individual files capped at `MaxSingleFileChars` (6,000 chars)
- File tree display capped at `MaxFileTreeChars` (4,000 chars)

**For ai-python:** Since it can't read files directly, it must either:
- (a) Fetch each file individually via backend-go API (slow for many files), or
- (b) Have backend-go provide a "smart context" endpoint that returns pre-selected file contents

Option (a) is more faithful but could require 20+ HTTP calls. Option (b) requires a new backend-go endpoint. **Recommendation: Start with option (a) using parallel file fetches, optimize later if latency is a problem.** The file tree endpoint already provides the full tree; ai-python can apply the priority/forbidden logic locally, then fetch only the files it needs.

### Anti-Patterns to Avoid
- **Caching the full system prompt when user message changes keyword matches:** The Go code caches the full prompt (including keyword-matched content) but note that keyword matches depend on the user message. The cache should only store the project-context portion (file tree, file contents, backend status, phase context, knowledge base). Keyword-matched examples/context should be computed per-request. However, looking at the Go code more carefully, it does cache the FULL prompt including keyword results -- this is a design flaw in the Go code (first request's keywords persist for 30 seconds). We should fix this in Python.
- **Blocking on context build:** All backend-go calls must be async. Never use synchronous HTTP in the context builder.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| TTL cache with eviction | Custom dict + timestamps + cleanup loop | `cachetools.TTLCache(maxsize=10, ttl=30)` | Go code has 20+ lines for cache management; cachetools does it in 1 line |
| HTTP client retry/timeout | Manual retry loops | httpx + tenacity (already in project) | Already proven in LLM client |
| Keyword matching | Regex or NLP | Simple `keyword in message.lower()` | Go code uses exact substring match; no need to over-engineer |

**Key insight:** The Go implementation is straightforward string manipulation. The Python port should mirror it exactly, not add complexity.

## Common Pitfalls

### Pitfall 1: Backend-go Auth for Internal Calls
**What goes wrong:** ai-python calls backend-go container endpoints but they require auth middleware (`RequireAuth()`). Internal service-to-service calls fail with 401.
**Why it happens:** Go code accesses services directly (in-process). Python must go through HTTP.
**How to avoid:** Either: (a) Add unauthenticated `/internal/` routes to backend-go, or (b) Forward the user's auth token from the original chat request through to backend-go calls. Option (b) is simpler and doesn't require Go changes.
**Warning signs:** 401 errors when fetching file tree or backend status.

### Pitfall 2: Cache Key Should Separate Project Context from Keyword Context
**What goes wrong:** Caching the entire system prompt (including keyword-matched content) means the first user's keywords persist for all subsequent users of the same container within the TTL window.
**Why it happens:** Go code has this exact bug -- it caches the full prompt.
**How to avoid:** Cache only the project-context portion (file tree + file contents + backend status + phases + KB docs). Prepend core instructions and keyword-matched content fresh each request.
**Warning signs:** User asks about "database" but gets React component examples from a previous request's cache.

### Pitfall 3: File Fetch N+1 Problem
**What goes wrong:** Building smart context requires reading potentially dozens of files, each as a separate HTTP call to backend-go.
**Why it happens:** Go reads files directly from disk (fast). Python must make HTTP round-trips (slow).
**How to avoid:** (a) Batch file fetches with `asyncio.gather` to parallelize. (b) Cache the file contents as part of the project context cache. (c) Consider a bulk file read endpoint on backend-go if latency is unacceptable.
**Warning signs:** Context build taking >2 seconds (Go does it in <100ms).

### Pitfall 4: Instructions Directory Not Found
**What goes wrong:** ai-python can't find `instructions/` directory at runtime in Docker.
**Why it happens:** Go code tries `instructions`, `../instructions`, `backend-go/instructions`. Python container has a different filesystem layout.
**How to avoid:** Mount the instructions directory into the ai-python container via docker-compose volume, or copy it during Docker build. Add a config setting `INSTRUCTIONS_PATH` to make it explicit.
**Warning signs:** Empty system prompts, no core instructions loaded, warning logs from instruction loader.

### Pitfall 5: Concurrent Cache Writes
**What goes wrong:** Multiple simultaneous requests for the same container both miss the cache and both build context, wasting resources.
**Why it happens:** Go uses a mutex. Python async code needs equivalent protection.
**How to avoid:** Use `asyncio.Lock` per container ID, or accept the race (TTL cache handles it gracefully -- worst case is one extra context build).
**Warning signs:** Duplicate context build log entries for the same container within milliseconds.

## Code Examples

### Context Builder Integration with Pipeline

```python
# Updated pipeline.py (Phase 4 changes)
async def run_chat_pipeline(
    request: ChatRequest,
    bus: ConversationEventBus,
    client: OpenRouterClient,
    context_builder: ContextBuilder,  # NEW
) -> None:
    # ... status + user echo (unchanged) ...

    # Phase 4: Build context-aware system prompt
    system_prompt = await context_builder.build_system_prompt(
        container_id=request.container_id,
        user_message=request.message,
    )

    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": request.message},
    ]

    # ... streaming (unchanged) ...
```

### TTL Cache with Separate Project Context

```python
from cachetools import TTLCache

class ContextBuilder:
    CACHE_TTL = 30  # seconds, matches Go ContextCacheTTL
    CACHE_MAX_SIZE = 10  # matches Go maxContextCacheItems

    def __init__(self, backend: BackendGoClient, loader: InstructionLoader):
        self._backend = backend
        self._loader = loader
        self._cache = TTLCache(maxsize=self.CACHE_MAX_SIZE, ttl=self.CACHE_TTL)

    async def build_system_prompt(self, container_id: str, user_message: str) -> str:
        # Per-request: keyword matching (NOT cached)
        core = self._loader.load_core_instructions()
        examples, ctx_files = self._loader.analyze_user_request(user_message)
        example_text = self._loader.load_examples(examples)
        context_text = self._loader.load_context(ctx_files)

        # Cached: project context (file tree, contents, status, phases, KB)
        project_ctx = self._cache.get(container_id)
        if project_ctx is None:
            project_ctx = await self._build_project_context(container_id)
            self._cache[container_id] = project_ctx

        return core + example_text + context_text + project_ctx

    def invalidate(self, container_id: str) -> None:
        self._cache.pop(container_id, None)
```

### InstructionLoader with Go-Equivalent Trigger Maps

```python
from pathlib import Path

# Exact copy from Go context_loader.go lines 23-49
EXAMPLE_TRIGGERS: dict[str, list[str]] = {
    "refactoring_examples.md": ["refactor", "reorganize", "restructure", "clean up", "cleanup", "optimize", "improve code", "split", "extract"],
    "component_creation_examples.md": ["component", "create component", "new component", "build component", "react component", "ui element"],
    # ... (all 13 entries from Go)
}

CONTEXT_TRIGGERS: dict[str, list[str]] = {
    "shadcn_documentation.md": ["shadcn", "ui component", "component library", "button", "dialog", "form", "input", "select", "dropdown"],
    # ... (all 8 entries from Go)
}

class InstructionLoader:
    def __init__(self, instructions_path: str):
        self._base = Path(instructions_path)
        self._core: str = ""
        self._examples: dict[str, str] = {}
        self._context: dict[str, str] = {}
        self._load_all()

    def _load_all(self) -> None:
        # Core instructions
        core_file = self._base / "guru_core.txt"
        if core_file.exists():
            self._core = core_file.read_text(encoding="utf-8")

        # Examples
        self._cache_directory(self._base / "examples", self._examples)

        # Context
        self._cache_directory(self._base / "context", self._context)

    def analyze_user_request(self, message: str) -> tuple[list[str], list[str]]:
        lower = message.lower()
        examples = []
        for filename, keywords in EXAMPLE_TRIGGERS.items():
            if filename not in self._examples:
                continue
            if any(kw in lower for kw in keywords):
                examples.append(filename)

        ctx_files = []
        for filename, keywords in CONTEXT_TRIGGERS.items():
            if filename not in self._context:
                continue
            if any(kw in lower for kw in keywords):
                ctx_files.append(filename)

        return examples, ctx_files
```

### Constants from Go (must match exactly)

```python
# From llm.go lines 32-41
MAX_CONTEXT_CHARS = 30_000
MAX_SINGLE_FILE_CHARS = 6_000
MAX_FILE_TREE_CHARS = 4_000
CONTEXT_CACHE_TTL = 30  # seconds
MAX_CONTEXT_CACHE_ITEMS = 10

# From llm.go lines 44-62
PRIORITY_FILES = [
    "src/App.tsx", "src/App.jsx", "src/main.tsx", "src/main.jsx",
    "src/index.tsx", "src/index.jsx", "package.json", "tsconfig.json",
    "vite.config.ts", "vite.config.js", "tailwind.config.ts",
    "tailwind.config.js", "next.config.ts", "next.config.js",
    "next.config.mjs", "backend/main.go", "backend/go.mod",
]

# From llm.go lines 65-92
FORBIDDEN_PATTERNS = [
    "node_modules", ".next", ".git/", "dist/", "build/", ".cache",
    ".turbo", "coverage/", ".env", "package-lock.json", "bun.lockb",
    "bun.lock", "pnpm-lock", "yarn.lock", "go.sum", "tmp/main",
    ".ico", ".svg", ".png", ".jpg", ".jpeg", ".gif",
    ".woff", ".woff2", ".ttf", ".eot",
]
```

## State of the Art

| Old Approach (Go) | New Approach (Python) | Impact |
|--------------------|-----------------------|--------|
| Direct filesystem access via `os.ReadFile` | HTTP calls to backend-go endpoints | Adds latency; mitigate with parallel fetches |
| Direct DB queries for phases/KB | HTTP calls to backend-go endpoints | Same API surface, different transport |
| Full prompt cached (including keyword matches) | Only project context cached, keywords computed per-request | Fixes a bug in Go code |
| Sequential data fetching | Parallel via `asyncio.gather` | Faster context assembly |
| In-process `sync.Mutex` for cache | `cachetools.TTLCache` (thread-safe, auto-eviction) | Simpler code, less manual management |

## Open Questions

1. **Backend-go Internal Routes**
   - What we know: Current container routes require auth middleware. Go code calls services directly in-process.
   - What's unclear: Whether to add `/internal/` unauthenticated routes or forward user auth tokens.
   - Recommendation: Forward auth tokens from the original request. The `ChatRequest` comes from backend-go, which already has the user's token. Pass it through as a header. This avoids Go changes.

2. **Instructions Directory Mounting**
   - What we know: Instructions live at `backend-go/instructions/` (29KB core + ~20 example/context files).
   - What's unclear: Best way to make them available to ai-python container.
   - Recommendation: Add a Docker volume mount in docker-compose: `./backend-go/instructions:/app/instructions:ro`. Add `INSTRUCTIONS_PATH=/app/instructions` to config.

3. **Bulk File Read Endpoint**
   - What we know: Building smart context may require reading 10-30 files via individual HTTP calls.
   - What's unclear: Whether latency will be acceptable.
   - Recommendation: Start with parallel individual fetches. If latency exceeds 1 second, add a bulk endpoint to backend-go later. This is an optimization, not a blocker.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | pytest 8.x + pytest-asyncio 0.24+ |
| Config file | `ai-python/pyproject.toml` `[tool.pytest.ini_options]` |
| Quick run command | `cd ai-python && python -m pytest tests/ -x -q` |
| Full suite command | `cd ai-python && python -m pytest tests/ -v` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| LLM-01 | System prompt includes file tree, file contents, backend status, phase context | unit | `cd ai-python && python -m pytest tests/test_context_builder.py -x` | No - Wave 0 |
| LLM-02 | Context cached with 30s TTL, invalidated on file changes | unit | `cd ai-python && python -m pytest tests/test_context_builder.py::test_cache_ttl -x` | No - Wave 0 |
| LLM-06 | Keyword-triggered instruction files loaded and injected | unit | `cd ai-python && python -m pytest tests/test_instruction_loader.py -x` | No - Wave 0 |

### Sampling Rate
- **Per task commit:** `cd ai-python && python -m pytest tests/test_context_builder.py tests/test_instruction_loader.py -x -q`
- **Per wave merge:** `cd ai-python && python -m pytest tests/ -v`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/test_context_builder.py` -- covers LLM-01, LLM-02
- [ ] `tests/test_instruction_loader.py` -- covers LLM-06
- [ ] `tests/test_backend_go_client.py` -- covers BackendGoClient HTTP calls
- [ ] `cachetools` added to `pyproject.toml` dependencies

## Sources

### Primary (HIGH confidence)
- `backend-go/internal/services/llm.go` -- lines 731-946: `buildIntelligentSystemPrompt`, `buildFileTreeString`, `buildSmartContext`, `getBackendStatus`, `buildPhaseContext`, `buildKnowledgeBaseContext`, cache management
- `backend-go/internal/services/context_loader.go` -- complete keyword trigger maps, instruction loading, `AnalyzeUserRequest`
- `backend-go/internal/services/file.go` -- `FileItem` struct, `GetFileTree`, `ReadFile`, `ResolveProjectPath`
- `backend-go/internal/routes/containers.go` -- lines 31-63: all HTTP endpoints for container operations
- `ai-python/src/llm/pipeline.py` -- current Phase 2 pipeline, integration point for context builder
- `ai-python/src/config.py` -- current settings, `backend_go_url`

### Secondary (MEDIUM confidence)
- `.planning/research/ARCHITECTURE.md` -- Pattern 5 (Context Builder with Backend-Go as Data Source)
- `.planning/REQUIREMENTS.md` -- LLM-01, LLM-02, LLM-06 requirement definitions

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - only one new dependency (cachetools), everything else already in project
- Architecture: HIGH - Go source code provides exact specification of what to build
- Pitfalls: HIGH - identified from direct comparison of Go in-process vs Python HTTP access patterns

**Research date:** 2026-03-18
**Valid until:** 2026-04-18 (stable domain, no external API dependencies)
