# Phase 5: Guru-Tag Parsing & Tool Execution - Research

**Researched:** 2026-03-18
**Domain:** LLM response parsing, tool dispatch via backend-go HTTP APIs
**Confidence:** HIGH

## Summary

Phase 5 implements the core guru-tag parsing and tool execution pipeline for ai-python. The Go backend already has a fully working implementation in `response_processor.go` and `tool_processor.go` that serves as the reference specification. The Python implementation must parse the same 6 guru-tag types using identical regex patterns, dispatch commands to backend-go via its existing HTTP API endpoints, stream `exec_output` events back through the EventBus, and handle `load_examples` tool calls using the already-implemented `InstructionLoader`.

The critical design challenge is that the Go backend executes guru commands **locally** (calling `WriteFile`, `DockerExec`, etc. as Go functions), but ai-python must call these operations via **HTTP APIs** on backend-go. Most operations have HTTP endpoints (write, rename, delete, add-dependency for frontend), but `guru-exec` and `guru-db-push` do NOT have dedicated HTTP endpoints -- they use `DockerExec` directly. This means either: (a) new endpoints must be added to backend-go, or (b) the ai-python service must find an alternative approach. The recommended approach is to add a thin `POST /:containerId/exec` endpoint to backend-go, since ai-python must NOT have direct Docker access (per REQUIREMENTS.md out-of-scope: "all file ops go through backend-go APIs").

**Primary recommendation:** Port the Go regex patterns exactly to Python `re` module, create a `ResponseProcessor` class and `ToolExecutor` class, add missing `exec` and `backend/restart` endpoints to backend-go, and integrate into the existing pipeline after LLM streaming completes.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| TOOL-01 | Parse guru-tags from LLM responses (guru-write, guru-exec, guru-rename, guru-delete, guru-add-dependency, guru-db-push) | Exact regex patterns extracted from Go source; Python re equivalents documented below |
| TOOL-02 | Execute parsed guru-tag commands via backend-go API (file write, command exec, etc.) | Backend-go HTTP API contracts documented; missing endpoints identified (exec, backend restart) |
| TOOL-04 | Execute multiple independent guru-write commands in parallel | asyncio.gather pattern for parallel HTTP calls; dependency ordering analysis documented |
| TOOL-06 | Process load_examples tool calls to fetch and inject example code | InstructionLoader already implemented in Python; Go tool_processor.go pattern documented for follow-up LLM call |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| re (stdlib) | Python 3.12 | Regex parsing for guru-tags | Exact port of Go regexp patterns; no external dependency needed |
| httpx | 0.28.x | HTTP calls to backend-go APIs | Already in project deps; used by BackendGoClient |
| asyncio (stdlib) | Python 3.12 | Parallel execution of independent commands | Already used throughout; asyncio.gather for parallel writes |
| pydantic | 2.x | Data models for parsed commands and results | Already in project deps; matches existing event types |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| structlog | 24.x | Structured logging for parsing and execution | Already configured in project |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| re (stdlib) | regex (PyPI) | regex supports Go-style (?s) flag natively, but stdlib re with re.DOTALL is sufficient for these patterns |
| Manual regex | XML parser (lxml) | Guru-tags are NOT valid XML (self-closing tags mixed with content tags); regex is the correct approach matching Go |

## Architecture Patterns

### Recommended Project Structure
```
ai-python/src/
  tools/
    __init__.py
    parser.py          # GuruTagParser - regex parsing (TOOL-01)
    executor.py         # ToolExecutor - dispatches to backend-go (TOOL-02, TOOL-04)
    models.py           # GuruCommand, ExecResult, ProcessedResponse dataclasses
  llm/
    pipeline.py         # Updated to integrate parsing + execution after streaming
```

### Pattern 1: Response Processor (Port from Go)
**What:** Parse full LLM response text after streaming completes, extract all guru-tags into typed command objects, produce cleaned response text.
**When to use:** After the LLM stream is fully consumed (all tokens collected).
**Key insight:** The Go implementation processes tags AFTER the full response is collected (not during streaming). This is because tags can span multiple tokens and must be parsed as complete structures.

```python
import re
from dataclasses import dataclass, field

@dataclass
class GuruCommand:
    type: str  # "write", "rename", "delete", "add-dependency", "db-push", "exec"
    file_path: str = ""
    content: str = ""
    old_path: str = ""
    new_path: str = ""
    package: str = ""
    scope: str = ""  # "frontend" or "backend"
    command: str = ""  # for "exec" type

@dataclass
class ProcessedResponse:
    cleaned_content: str
    commands: list[GuruCommand] = field(default_factory=list)
    has_commands: bool = False

# Exact regex ports from Go response_processor.go lines 57-71
GURU_WRITE_RE = re.compile(r'<guru-write\s+file_path="([^"]+)">(.*?)</guru-write>', re.DOTALL)
GURU_RENAME_RE = re.compile(r'<guru-rename\s+from="([^"]+)"\s+to="([^"]+)"\s*/?>')
GURU_DELETE_RE = re.compile(r'<guru-delete\s+file_path="([^"]+)"\s*/?>')
GURU_ADD_DEP_RE = re.compile(r'<guru-add-dependency\s+package="([^"]+)"(?:\s+scope="([^"]*)")?\s*/?>')
GURU_DB_PUSH_RE = re.compile(r'<guru-db-push\s*/?>')
GURU_EXEC_RE = re.compile(r'<guru-exec\s+command="([^"]+)"(?:\s+scope="([^"]*)")?\s*/?>')
GURU_THINKING_RE = re.compile(r'<guru-thinking>.*?</guru-thinking>', re.DOTALL)
GURU_CODE_RE = re.compile(r'<guru-code>(.*?)</guru-code>', re.DOTALL)
LOAD_EXAMPLES_RE = re.compile(r'<load_examples>(.*?)</load_examples>', re.DOTALL)
```

### Pattern 2: Parallel Write Execution (TOOL-04)
**What:** Execute multiple independent guru-write commands concurrently using asyncio.gather.
**When to use:** When the parsed response contains multiple write commands.
**Key insight:** Write commands are independent (different files). Rename/delete/exec may have ordering dependencies. The Go implementation executes sequentially, but Python can improve on this for writes.

```python
async def execute_commands(self, container_id: str, commands: list[GuruCommand]) -> list[ExecResult]:
    # Separate writes (parallelizable) from sequential ops
    writes = [c for c in commands if c.type == "write"]
    others = [c for c in commands if c.type != "write"]

    # Execute writes in parallel
    if writes:
        await asyncio.gather(*[
            self._execute_write(container_id, cmd) for cmd in writes
        ])

    # Execute others sequentially (exec, rename, delete, add-dep, db-push)
    for cmd in others:
        await self._execute_command(container_id, cmd)
```

### Pattern 3: Tool Call Follow-Up (TOOL-06 - load_examples)
**What:** When LLM emits `<load_examples>file1.md, file2.md</load_examples>`, parse the filenames, load content from InstructionLoader, inject as a follow-up user message, and re-stream.
**When to use:** After initial LLM stream completes, before guru-tag processing.
**Key insight from Go (llm.go lines 371-396):** Tool call processing happens BEFORE guru-tag parsing. The flow is:
1. Stream LLM response
2. Check for tool calls (load_examples)
3. If found: clean response, build follow-up messages with example content, re-stream
4. Concatenate responses
5. Parse guru-tags on the combined response

### Anti-Patterns to Avoid
- **Parsing during streaming:** Do NOT try to parse guru-tags token-by-token during streaming. Tags span multiple chunks. Wait for full response.
- **Direct Docker access:** ai-python must NEVER call Docker directly. All container operations go through backend-go HTTP APIs.
- **Ignoring normalizeFilePath:** The Go code auto-prefixes `src/` for certain paths. The Python parser MUST replicate this normalization exactly.
- **Blocking the event bus:** Execute commands asynchronously but stream exec_output events as they complete, not all at the end.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Regex patterns | New patterns | Exact ports from Go `response_processor.go` | Must produce identical parse results |
| File path normalization | Custom logic | Port `normalizeFilePath` from Go lines 213-247 | Edge cases with top-level files, backend/ prefix, public/ |
| Example loading | New loader | Existing `InstructionLoader.load_examples()` | Already implemented and tested in Phase 4 |
| Event data models | New models | Existing `ExecOutputEventData` from `events/types.py` | Already defined with correct serialization aliases |

## Common Pitfalls

### Pitfall 1: Missing HTTP Endpoints on Backend-Go
**What goes wrong:** ai-python tries to call `POST /containers/{id}/exec` but no such endpoint exists. The Go code calls `DockerExec` directly.
**Why it happens:** The Go service is monolithic -- it has direct access to Docker. ai-python is a separate service.
**How to avoid:** Add `POST /:containerId/exec` endpoint to backend-go that accepts `{"command": "...", "scope": "frontend|backend"}` and returns `{"output": "...", "exitCode": 0, "success": true}`. Similarly, for `db-push`, use `POST /:containerId/backend/start` (restart triggers schema creation).
**Warning signs:** 404 errors when ai-python tries to execute commands.

### Pitfall 2: Regex Flag Differences (Go vs Python)
**What goes wrong:** Go's `(?s)` flag (dot matches newline) must be translated to Python's `re.DOTALL`.
**Why it happens:** Different regex syntax between languages.
**How to avoid:** Every Go pattern with `(?s)` prefix gets `re.DOTALL` flag in Python. Already handled in the patterns above.
**Warning signs:** guru-write content with newlines not being captured.

### Pitfall 3: Scope Defaults
**What goes wrong:** Missing scope handling causes wrong container to be targeted.
**Why it happens:** `guru-add-dependency` defaults to "frontend", `guru-exec` defaults to "backend" -- these are DIFFERENT defaults.
**How to avoid:** Explicitly set defaults per command type, matching Go exactly (response_processor.go lines 107-115 and 126-135).

### Pitfall 4: Order of Operations
**What goes wrong:** Tool calls (load_examples) processed after guru-tags, causing the follow-up LLM call to not generate code.
**Why it happens:** Wrong pipeline ordering.
**How to avoid:** Follow Go's exact order: (1) Stream LLM, (2) Process tool calls + follow-up, (3) Parse guru-tags on combined response, (4) Execute commands, (5) Stream exec_output events.

### Pitfall 5: Backend Restart After Write
**What goes wrong:** Backend Go code is written but the container doesn't restart, so changes aren't picked up.
**Why it happens:** Go code auto-restarts backend when `backendFilesWritten` is true (response_processor.go lines 349-370). Python must replicate this.
**How to avoid:** After executing write commands, check if any file_path starts with `backend/`. If so, call `POST /:containerId/backend/stop` then `POST /:containerId/backend/start` on backend-go.

## Code Examples

### Exact Regex Patterns (from Go response_processor.go)

All 6 guru-tag patterns ported from Go, plus cleaning patterns:

```python
# Source: backend-go/internal/services/response_processor.go lines 57-71
import re

# Command tags
GURU_WRITE_RE = re.compile(
    r'<guru-write\s+file_path="([^"]+)">(.*?)</guru-write>', re.DOTALL
)
GURU_RENAME_RE = re.compile(
    r'<guru-rename\s+from="([^"]+)"\s+to="([^"]+)"\s*/?>'
)
GURU_DELETE_RE = re.compile(
    r'<guru-delete\s+file_path="([^"]+)"\s*/?>'
)
GURU_ADD_DEP_RE = re.compile(
    r'<guru-add-dependency\s+package="([^"]+)"(?:\s+scope="([^"]*)")?\s*/?>'
)
GURU_DB_PUSH_RE = re.compile(r'<guru-db-push\s*/?>')
GURU_EXEC_RE = re.compile(
    r'<guru-exec\s+command="([^"]+)"(?:\s+scope="([^"]*)")?\s*/?>'
)

# Cleaning patterns
GURU_THINKING_RE = re.compile(r'<guru-thinking>.*?</guru-thinking>', re.DOTALL)
GURU_CODE_RE = re.compile(r'<guru-code>(.*?)</guru-code>', re.DOTALL)

# Tool call patterns (from tool_processor.go line 22)
LOAD_EXAMPLES_RE = re.compile(r'<load_examples>(.*?)</load_examples>', re.DOTALL)
```

### File Path Normalization (from Go response_processor.go lines 213-247)

```python
# Source: backend-go/internal/services/response_processor.go lines 213-247
TOP_LEVEL_FILES = [
    "package.json", "tsconfig.json", "vite.config", "tailwind.config",
    "postcss.config", "eslint", ".env", "index.html",
    ".gitignore", "README",
]

def normalize_file_path(path: str) -> str:
    path = path.strip().lstrip("/")

    # Backend paths stay as-is
    if path.startswith(("backend/", "backend\\")):
        return path

    # Already has src/ prefix
    if path.startswith(("src/", "src\\")):
        return path

    # Top-level config files should not get src/ prefix
    for prefix in TOP_LEVEL_FILES:
        if path.startswith(prefix):
            return path

    # Public directory stays as-is
    if path.startswith(("public/", "public\\")):
        return path

    # Prefix with src/ for other paths
    return "src/" + path
```

### Backend-Go API Contracts for Tool Execution

```python
# Source: backend-go/internal/routes/containers.go

# Write file: PUT /containers/{container_id}/files
# Body: {"path": "src/App.tsx", "content": "..."}
# Response: {"success": true, "message": "File updated successfully", "path": "...", "shouldRefreshPreview": true}

# Rename file: PUT /containers/{container_id}/files/rename
# Body: {"oldPath": "src/old.tsx", "newPath": "src/new.tsx"}
# Response: {"success": true, "message": "File renamed successfully"}

# Delete file: DELETE /containers/{container_id}/files
# Body: {"path": "src/unused.tsx"}
# Response: {"success": true, "message": "File removed successfully"}

# Add dependency: POST /containers/{container_id}/dependencies
# Body: {"packageName": "axios", "isDev": false}
# Response: {"success": true, "message": "Dependency added successfully", "output": "..."}
# NOTE: This endpoint only supports frontend scope (runs bun add in project root).
# Backend Go deps are managed via go mod tidy inside the sandbox container (needs exec endpoint).

# Backend start: POST /containers/{container_id}/backend/start
# Body: {"backendType": "golang"} (optional)
# Response: {"success": true, "backendPort": 8080, ...}

# Backend stop: POST /containers/{container_id}/backend/stop
# Response: {"success": true, "message": "Backend stopped"}

# MISSING - needs to be added to backend-go:
# Exec command: POST /containers/{container_id}/exec
# Body: {"command": "go mod tidy", "scope": "backend"}
# Response: {"success": true, "output": "...", "exitCode": 0}
```

### Pipeline Integration Point

```python
# Source: current pipeline.py + Go llm.go lines 370-540 pattern
async def run_chat_pipeline(request, bus, client, context_builder, tool_executor, auth_token=""):
    # ... existing steps 1-4 (status, echo, build prompt, stream) ...

    full_response = "".join(full_response_parts)

    # Step 5: Process tool calls (load_examples) - BEFORE guru-tag parsing
    full_response = await process_tool_calls(full_response, instruction_loader, client, bus, messages)

    # Step 6: Parse guru-tags
    processed = parse_guru_tags(full_response)

    # Step 7: Execute commands if any
    if processed.has_commands:
        # Emit appropriate status
        await emit_generation_status(bus, processed.commands)

        # Execute (writes in parallel, others sequential)
        exec_results = await tool_executor.execute_commands(
            container_id=request.container_id,
            commands=processed.commands,
            auth_token=auth_token,
        )

        # Stream exec_output events
        for result in exec_results:
            await bus.emit("exec_output", ExecOutputEventData(
                command=result.command,
                scope=result.scope,
                output=result.output,
                exit_code=result.exit_code,
                success=result.success,
            ))

        # Invalidate context cache (files changed)
        context_builder.invalidate(request.container_id)

    # Step 8: Done event with command count
    await bus.emit("status", StatusEventData(status="ready", message="Application is ready!"))
    await bus.emit_done(DoneEventData(
        id=assistant_id,
        has_commands=processed.has_commands,
        commands=len(processed.commands),
    ))
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Monolithic Go service | Separate Python AI service calling Go APIs | This migration | Need HTTP API layer for operations Go did internally |
| Sequential command execution | Parallel writes + sequential others | This phase | Improved performance for multi-file generation |

## Open Questions

1. **Missing `exec` endpoint on backend-go**
   - What we know: Go code calls `DockerExec` directly; no HTTP endpoint exists
   - What's unclear: Should we add a new endpoint or use an alternative approach?
   - Recommendation: Add `POST /:containerId/exec` to backend-go. This is minimal (10-15 lines of Go), and the alternative (giving ai-python Docker access) violates the architecture. This should be a prerequisite task in the plan.

2. **Backend-scope dependency management**
   - What we know: `handleAddDependency` hardcodes `scope: "frontend"` and runs `bun add`. Go backend deps use `go mod tidy` inside the container.
   - What's unclear: How should ai-python handle `guru-add-dependency` with `scope="backend"`?
   - Recommendation: For backend scope, use the new `exec` endpoint to run `go get {package}` inside the backend container. The existing dependency endpoint only works for frontend/bun.

3. **db-push implementation**
   - What we know: Go handles db-push by marking `backendFilesWritten = true`, which triggers backend restart. The Go backend uses `ensureSchema()` on start.
   - What's unclear: N/A -- the pattern is clear.
   - Recommendation: For db-push, call `POST /:containerId/backend/stop` then `POST /:containerId/backend/start`. This triggers the restart that runs `ensureSchema()`.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | pytest 8.x + pytest-asyncio |
| Config file | ai-python/pyproject.toml (existing) |
| Quick run command | `cd ai-python && python -m pytest tests/ -x -q` |
| Full suite command | `cd ai-python && python -m pytest tests/ -v` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| TOOL-01 | Parse all 6 guru-tag types from response text | unit | `cd ai-python && python -m pytest tests/test_parser.py -x` | Wave 0 |
| TOOL-01 | normalizeFilePath produces correct paths | unit | `cd ai-python && python -m pytest tests/test_parser.py::test_normalize_file_path -x` | Wave 0 |
| TOOL-01 | Clean guru-tags from response (preserve guru-code content, strip thinking) | unit | `cd ai-python && python -m pytest tests/test_parser.py::test_clean_tags -x` | Wave 0 |
| TOOL-02 | Execute write command via backend-go API | unit | `cd ai-python && python -m pytest tests/test_executor.py::test_write -x` | Wave 0 |
| TOOL-02 | Execute rename, delete, add-dependency commands | unit | `cd ai-python && python -m pytest tests/test_executor.py -x` | Wave 0 |
| TOOL-02 | Execute exec command via new backend-go endpoint | unit | `cd ai-python && python -m pytest tests/test_executor.py::test_exec -x` | Wave 0 |
| TOOL-02 | Backend restart triggered after backend file writes | unit | `cd ai-python && python -m pytest tests/test_executor.py::test_backend_restart -x` | Wave 0 |
| TOOL-04 | Multiple writes execute in parallel (asyncio.gather) | unit | `cd ai-python && python -m pytest tests/test_executor.py::test_parallel_writes -x` | Wave 0 |
| TOOL-06 | Parse load_examples tags and extract filenames | unit | `cd ai-python && python -m pytest tests/test_parser.py::test_load_examples -x` | Wave 0 |
| TOOL-06 | Follow-up LLM call with example content | unit | `cd ai-python && python -m pytest tests/test_pipeline.py::test_tool_call_followup -x` | Wave 0 |

### Sampling Rate
- **Per task commit:** `cd ai-python && python -m pytest tests/ -x -q`
- **Per wave merge:** `cd ai-python && python -m pytest tests/ -v`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `ai-python/tests/test_parser.py` -- covers TOOL-01 (regex parsing, normalization, cleaning)
- [ ] `ai-python/tests/test_executor.py` -- covers TOOL-02, TOOL-04 (HTTP dispatch, parallel writes)
- [ ] `ai-python/tests/test_pipeline.py` -- covers TOOL-06 (tool call follow-up integration)

## Sources

### Primary (HIGH confidence)
- `backend-go/internal/services/response_processor.go` -- All 6 guru-tag regex patterns, normalizeFilePath logic, ExecuteGuruCommands flow
- `backend-go/internal/services/tool_processor.go` -- load_examples parsing and ProcessToolCalls flow
- `backend-go/internal/services/llm.go` -- Full pipeline integration: tool calls -> guru-tags -> execution -> events
- `backend-go/internal/routes/containers.go` -- HTTP API contracts for file operations, dependencies, backend management
- `ai-python/src/events/types.py` -- Existing ExecOutputEventData model
- `ai-python/src/clients/backend_go.py` -- Existing BackendGoClient patterns
- `ai-python/src/prompts/instruction_loader.py` -- Existing InstructionLoader for load_examples

### Secondary (MEDIUM confidence)
- None -- all findings come from direct source code analysis

### Tertiary (LOW confidence)
- None

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- all libraries already in project, no new deps needed
- Architecture: HIGH -- direct port from working Go implementation with clear patterns
- Pitfalls: HIGH -- identified from actual code analysis, not speculation
- API contracts: HIGH -- extracted from route handlers and service functions

**Research date:** 2026-03-18
**Valid until:** 2026-04-18 (stable -- internal codebase, not external APIs)
