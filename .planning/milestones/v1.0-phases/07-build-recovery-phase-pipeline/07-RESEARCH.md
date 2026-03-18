# Phase 7: Build Recovery & Phase Pipeline - Research

**Researched:** 2026-03-18
**Domain:** Build error recovery loop, phase pipeline tag parsing, phase state management via backend-go API
**Confidence:** HIGH

## Summary

Phase 7 ports two major features from the Go backend to the Python AI service: (1) automatic build error recovery with retry loop, and (2) phase pipeline tag parsing and state management. Both features are well-documented in the Go source with clear, deterministic logic that can be directly ported.

The **build recovery** system detects compilation failures after backend code generation by executing `go build ./...` inside the container, feeds the error output back to the LLM with a fix prompt, re-applies corrected guru-tags, and retries up to 2 times. The **phase pipeline** system parses three new guru-tag types (`guru-plan`, `guru-phase-complete`, `guru-phase-start`), persists phase state via backend-go API endpoints, and emits `phase_update` SSE events to the frontend.

**Primary recommendation:** Extend `ProcessedResponse` and `parse_guru_tags` to handle phase tags, add a `BuildRecoveryService` that orchestrates the retry loop via existing `BackendGoClient.exec_command`, and add phase management methods to `BackendGoClient` for the PATCH endpoint. The pipeline orchestrates both features after tool execution.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| TOOL-03 | AI service detects build/compile failures and retries with error context (max 2 retries) | Go `attemptBuildRecovery` in llm.go lines 546-624 provides exact retry logic: exec `go build ./...`, check exit code, construct error prompt, stream fix, re-parse guru-tags, execute, recurse. Python can use existing `BackendGoClient.exec_command` to run build check. |
| AGNT-01 | AI service processes phase pipeline tags (`guru-plan`, `guru-phase-complete`, `guru-phase-start`) for multi-phase development | Go `response_processor.go` lines 64-68 define regex patterns; Go `llm.go` lines 437-489 show phase plan creation via DB and phase transitions with auto_advance logic. Python calls backend-go REST API (GET/PATCH `/phases`) instead of direct DB access. |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| httpx | (existing) | HTTP calls to backend-go for build check and phase API | Already in use by BackendGoClient |
| structlog | (existing) | Structured logging for retry attempts | Already in use across ai-python |
| re | stdlib | Regex for guru-plan, guru-phase-complete, guru-phase-start tags | Already used in parser.py |
| asyncio | stdlib | Async sleep between retry attempts | Already used in executor.py |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| pydantic | (existing) | PhaseUpdateEventData model | Already defined in events/types.py |
| dataclasses | stdlib | PhasePlanEntry, PhaseTransition models | Internal-only types, matching Phase 5 convention |

No new dependencies required. All needed libraries are already in the project.

## Architecture Patterns

### Recommended Project Structure
```
ai-python/src/
  tools/
    parser.py          # MODIFY: add guru-plan, guru-phase-complete, guru-phase-start regex + parsing
    models.py          # MODIFY: add PhasePlanEntry, PhaseTransition, extend ProcessedResponse
    executor.py        # NO CHANGE
  recovery/
    __init__.py
    build_checker.py   # NEW: BuildRecoveryService - retry loop + build verification
  pipeline/
    __init__.py
    phase_manager.py   # NEW: PhaseManager - phase tag handling, API calls, event emission
  clients/
    backend_go.py      # MODIFY: add complete_phase() method (PATCH endpoint)
  events/
    types.py           # NO CHANGE (PhaseUpdateEventData already exists)
  llm/
    pipeline.py        # MODIFY: integrate build recovery + phase handling after tool execution
```

### Pattern 1: Build Recovery Retry Loop
**What:** After backend file writes, verify build via `exec_command("go build ./...", "backend")`, feed errors back to LLM, re-apply fixes, recurse up to max retries.
**When to use:** Only when `processed.has_commands` is True AND any write command targets `backend/` paths.
**Example:**
```python
# Source: Go llm.go lines 546-624 (attemptBuildRecovery)
class BuildRecoveryService:
    MAX_RETRIES = 2

    async def attempt_recovery(
        self,
        bus: ConversationEventBus,
        client: OpenRouterClient,
        backend_client: BackendGoClient,
        container_id: str,
        messages: list[dict],       # original API messages
        last_response: str,         # last LLM response text
        auth_token: str,
        attempt: int = 0,
    ) -> None:
        if attempt >= self.MAX_RETRIES:
            logger.warning("build_recovery_max_retries", container_id=container_id, attempts=self.MAX_RETRIES)
            await bus.emit("status", StatusEventData(
                status="fixing_errors",
                message=f"Build failed after {self.MAX_RETRIES} retries. Please check errors.",
            ))
            return

        # Wait for backend container readiness (Go uses 3s sleep)
        await asyncio.sleep(3)

        # Run build check via backend-go exec endpoint
        result = await backend_client.exec_command(
            container_id, "cd /workspaces/backend && go build ./...", "backend", auth_token
        )
        exit_code = result.get("exitCode", -1)
        output = result.get("output", "")

        if exit_code == 0:
            logger.info("build_recovery_success", container_id=container_id, attempt=attempt)
            return

        # Build failed - send error to LLM for fix
        logger.info("build_recovery_retry", container_id=container_id, attempt=attempt + 1)
        await bus.emit("status", StatusEventData(
            status="fixing_errors",
            message=f"Build failed, auto-fixing (attempt {attempt + 1}/{self.MAX_RETRIES})...",
        ))

        error_prompt = (
            f"The Go backend build failed with the following error:\n\n"
            f"```\n{output}\n```\n\n"
            f"Please fix the code. Only rewrite the file(s) that contain errors. "
            f"Use <guru-write> tags to write the corrected file(s)."
        )

        recovery_messages = messages + [
            {"role": "assistant", "content": last_response},
            {"role": "user", "content": error_prompt},
        ]

        # Stream fix response
        fix_parts: list[str] = []
        async for token in client.stream_chat(recovery_messages):
            fix_parts.append(token)
            await bus.emit("assistant", AssistantEventData(content=token))
        fix_response = "".join(fix_parts)

        # Parse and execute fix commands
        fix_processed = parse_guru_tags(fix_response)
        if fix_processed.has_commands:
            from src.tools.executor import ToolExecutor
            tool_executor = ToolExecutor(backend_client)
            await tool_executor.execute_commands(container_id, fix_processed.commands, auth_token)
            # Invalidate context cache
            # (caller handles this)

        # Recurse
        await self.attempt_recovery(
            bus, client, backend_client, container_id,
            messages, fix_response, auth_token, attempt + 1
        )
```

### Pattern 2: Phase Pipeline Tag Parsing
**What:** Parse `guru-plan`, `guru-phase-complete`, `guru-phase-start` from LLM response alongside existing guru-tags.
**When to use:** Always - these tags are parsed as part of the existing `parse_guru_tags` flow.
**Example:**
```python
# Source: Go response_processor.go lines 64-68
GURU_PLAN_RE = re.compile(r'<guru-plan>(.*?)</guru-plan>', re.DOTALL)
GURU_PHASE_ENTRY_RE = re.compile(
    r'<phase\s+key="([^"]+)"\s+label="([^"]+)"\s+auto_advance="([^"]+)"\s*/>'
)
GURU_PHASE_COMPLETE_RE = re.compile(
    r'<guru-phase-complete\s+key="([^"]+)"(?:\s+summary="([^"]*)")?\s*/>'
)
GURU_PHASE_START_RE = re.compile(
    r'<guru-phase-start\s+key="([^"]+)"\s*/>'
)
```

### Pattern 3: Phase State Management via Backend-Go API
**What:** After parsing phase tags, call backend-go endpoints to persist state and emit SSE events.
**When to use:** When ProcessedResponse contains phase_plan or phase_transitions.
**Example:**
```python
# Source: Go llm.go lines 437-489
class PhaseManager:
    async def handle_phase_plan(self, bus, container_id, phase_plan, auth_token):
        """Create phases via backend-go. Emit phase_update SSE."""
        # Backend-go handles phase creation via the LLM service directly (DB access)
        # In Python, we need a backend-go API endpoint OR create phases via exec
        # IMPORTANT: The Go backend creates phases directly via DB.
        # The Python service should call a backend-go API for this.
        # Existing endpoint: GET /containers/:id/phases (read only)
        # Existing endpoint: PATCH /containers/:id/phases/:key (complete only)
        # MISSING: POST endpoint to create phases from guru-plan
        # --> Need to add this endpoint to backend-go, OR
        # --> Have the Python service call exec_command to invoke a phase creation script
        pass

    async def handle_phase_transitions(self, bus, backend_client, container_id, transitions, auth_token):
        """Process phase-complete and phase-start transitions."""
        for transition in transitions:
            if transition.type == "complete":
                # Use existing PATCH endpoint
                await backend_client.complete_phase(container_id, transition.key, auth_token)
                await bus.emit("phase_update", PhaseUpdateEventData(
                    action="phase_completed", key=transition.key
                ))
```

### Anti-Patterns to Avoid
- **Direct DB access from Python:** The Go backend owns the database. Python MUST go through backend-go REST API for all phase state changes. Go accesses DB directly because it IS the backend.
- **Blocking sleep in async code:** Use `await asyncio.sleep(3)` not `time.sleep(3)` for the build check delay.
- **Unbounded recursion:** Always check `attempt >= MAX_RETRIES` before recursing in build recovery.
- **Emitting events after channel close:** Build recovery runs synchronously within the pipeline, so the event bus is still active. Do NOT run it in a fire-and-forget goroutine equivalent.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Build verification | Custom Docker exec wrapper | `BackendGoClient.exec_command("go build ./...", "backend")` | Already handles HTTP, errors, auth |
| Phase state persistence | Direct DB queries | Backend-go REST API (GET/PATCH `/phases`) | Python doesn't have DB access; Go owns the schema |
| Retry loop | Custom retry decorator | Simple recursive function with attempt counter | Go uses simple recursion; tenacity is overkill for 2-retry max |
| SSE event emission | Custom event formatting | Existing `ConversationEventBus.emit("phase_update", PhaseUpdateEventData(...))` | Event types already defined |

**Key insight:** The Go backend does direct Docker exec and direct DB access because it runs on the same host. The Python service MUST use backend-go's HTTP API for all operations -- `exec_command` for build checks, REST endpoints for phase management.

## Common Pitfalls

### Pitfall 1: Missing Backend-Go API for Phase Creation
**What goes wrong:** The Go backend creates phases via direct DB insert (`repositories.CreatePhases`). There is no REST endpoint to create phases from outside.
**Why it happens:** Go's LLM service has direct DB access; Python does not.
**How to avoid:** Either (a) add a POST `/containers/:id/phases` endpoint to backend-go, or (b) use the existing GET endpoint to read phases and rely on the Go LLM service for creation (i.e., phase creation is Go-only, Python only handles transitions). Option (b) is simpler if the Go LLM service is still active for some flows.
**Warning signs:** 404 responses when trying to POST phases.
**Recommendation:** Add a POST endpoint to backend-go for phase creation. This is a small addition (~20 lines) and makes the Python service fully autonomous.

### Pitfall 2: Build Check Exec Command Path
**What goes wrong:** The Go code runs `cd /workspaces/backend && go build ./...` inside the container. The Python service uses `exec_command` which takes `command` and `scope` params.
**Why it happens:** The backend-go exec endpoint resolves container names and work directories based on scope.
**How to avoid:** Use scope="backend" and command="go build ./..." -- the backend-go exec handler already sets workDir to `/workspaces/backend` for backend scope (see response_processor.go line 301).
**Warning signs:** Build check passes when it should fail (wrong working directory).

### Pitfall 3: Race Condition Between File Write and Build Check
**What goes wrong:** Build check runs before files are fully written/synced in the container.
**Why it happens:** File writes are async; container filesystem may not be immediately consistent.
**How to avoid:** The Go code uses a 3-second sleep before the build check. Python should do the same: `await asyncio.sleep(3)`. The backend restart (stop+start) that happens after backend file writes also provides time for the filesystem to settle.
**Warning signs:** Intermittent false build failures.

### Pitfall 4: Auto-Advance vs Manual Phase Completion
**What goes wrong:** All phases are auto-completed when some should require user approval.
**Why it happens:** The Go code checks `phase.AutoAdvance` before deciding whether to call `CompletePhase` or just emit a "phase_ready" event.
**How to avoid:** Check the auto_advance flag from the phases API response before completing. If `auto_advance=false`, emit `phase_ready` event instead of `phase_completed`, and let the user click "Mark as Done" in the UI.
**Warning signs:** Users lose control over phase progression.

### Pitfall 5: Build Recovery Running After Stream Close
**What goes wrong:** Build recovery tries to emit events after the SSE connection is closed.
**Why it happens:** If build recovery is run as a background task (fire-and-forget), the event bus may already be closed.
**How to avoid:** Build recovery MUST run synchronously within the pipeline, BEFORE emitting the "ready" and "done" events. The Go code does this -- `attemptBuildRecovery` is called inline, not in a goroutine.
**Warning signs:** Lost status events, client never sees "fixing_errors" status.

## Code Examples

### Build Check via exec_command
```python
# Execute build check through backend-go API
result = await backend_client.exec_command(
    container_id=container_id,
    command="go build ./...",
    scope="backend",
    auth_token=auth_token,
)
exit_code = result.get("exitCode", -1)
build_output = result.get("output", "")
build_succeeded = exit_code == 0
```

### Phase Plan Parsing (from Go response_processor.go)
```python
# Input: <guru-plan>
#   <phase key="ba" label="Business Analysis" auto_advance="true"/>
#   <phase key="design_frontend" label="Frontend Design" auto_advance="true"/>
#   <phase key="backend" label="Backend Development" auto_advance="true"/>
#   <phase key="testing" label="Testing & Integration" auto_advance="false"/>
# </guru-plan>

@dataclass
class PhasePlanEntry:
    key: str
    label: str
    auto_advance: bool

@dataclass
class PhaseTransition:
    type: str  # "complete" or "start"
    key: str
    summary: str = ""

# Extended ProcessedResponse
@dataclass
class ProcessedResponse:
    cleaned_content: str
    commands: list[GuruCommand] = field(default_factory=list)
    has_commands: bool = False
    phase_plan: list[PhasePlanEntry] = field(default_factory=list)
    phase_transitions: list[PhaseTransition] = field(default_factory=list)
    has_phase_plan: bool = False
```

### Phase Update Event Emission
```python
# Source: Go llm.go line 460
# Plan created
await bus.emit("phase_update", PhaseUpdateEventData(action="plan_created"))

# Phase auto-completed (auto_advance=true)
await bus.emit("phase_update", PhaseUpdateEventData(action="phase_completed", key=phase_key))

# Phase ready for user approval (auto_advance=false)
await bus.emit("phase_update", PhaseUpdateEventData(
    action="phase_ready", key=phase_key, summary=summary
))
```

### Complete Pipeline Integration Point
```python
# In run_chat_pipeline, after tool execution (step 7) and before ready/done (step 8):

# 7a. Handle phase plan creation
if processed.has_phase_plan:
    await phase_manager.create_phases(container_id, processed.phase_plan, auth_token)
    await bus.emit("phase_update", PhaseUpdateEventData(action="plan_created"))

# 7b. Handle phase transitions
for transition in processed.phase_transitions:
    await phase_manager.handle_transition(bus, container_id, transition, auth_token)

# 7c. Build recovery for backend files
has_backend_writes = any(
    cmd.type == "write" and cmd.file_path.startswith("backend/")
    for cmd in processed.commands
)
if has_backend_writes:
    await bus.emit("status", StatusEventData(status="building", message="Verifying build..."))
    await build_recovery.attempt_recovery(
        bus, client, backend_client, container_id,
        messages, full_response, auth_token
    )

# 8. Status: ready + done (existing)
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| No build recovery | Go backend has 2-retry build recovery | Existing in Go | Must port to Python |
| No phase pipeline in Python | Go handles all phase logic | Existing in Go | Python needs parity |

**Key constraint:** The Go backend handles phase creation via direct DB access. The Python service needs either (a) a new REST endpoint for phase creation, or (b) to delegate guru-plan handling to the Go service. Since the goal is to move LLM processing to Python, option (a) is preferred.

## Open Questions

1. **Phase Creation API Endpoint**
   - What we know: Go creates phases via `repositories.CreatePhases` (direct DB). Backend-go exposes GET (read) and PATCH (complete) for phases, but no POST (create).
   - What's unclear: Should we add a POST endpoint to backend-go, or should phase creation remain Go-only?
   - Recommendation: Add `POST /containers/:id/phases` to backend-go that accepts `[{key, label, auto_advance}]` body. ~20 lines of Go code. This keeps Python fully autonomous.

2. **Frontend Build Checks**
   - What we know: Go only checks backend (Go) builds. No frontend (TypeScript/Vite) build verification.
   - What's unclear: Should Python also verify frontend builds?
   - Recommendation: Match Go behavior -- only verify Go backend builds for now. Frontend build errors are visible to the user in the browser.

3. **Build Check Command Routing**
   - What we know: Go runs `DockerExec` directly. Python must go through `exec_command` API.
   - What's unclear: Does the exec_command API properly handle the `go build ./...` command with the right working directory?
   - Recommendation: The exec endpoint sets workDir based on scope. Use `scope="backend"` and `command="go build ./..."` -- the backend-go handler resolves to `/workspaces/backend`.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | pytest + pytest-asyncio (existing) |
| Config file | ai-python/pyproject.toml |
| Quick run command | `cd ai-python && python -m pytest tests/ -x -q` |
| Full suite command | `cd ai-python && python -m pytest tests/ -v` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| TOOL-03 | Build failure detection triggers retry | unit | `cd ai-python && python -m pytest tests/test_build_recovery.py -x` | No - Wave 0 |
| TOOL-03 | Max 2 retries then report error | unit | `cd ai-python && python -m pytest tests/test_build_recovery.py::test_max_retries -x` | No - Wave 0 |
| TOOL-03 | Error output fed back to LLM as prompt | unit | `cd ai-python && python -m pytest tests/test_build_recovery.py::test_error_prompt -x` | No - Wave 0 |
| AGNT-01 | guru-plan tag parsed into PhasePlanEntry list | unit | `cd ai-python && python -m pytest tests/test_parser.py::test_parse_guru_plan -x` | No - Wave 0 |
| AGNT-01 | guru-phase-complete tag parsed with key and summary | unit | `cd ai-python && python -m pytest tests/test_parser.py::test_parse_phase_complete -x` | No - Wave 0 |
| AGNT-01 | guru-phase-start tag parsed with key | unit | `cd ai-python && python -m pytest tests/test_parser.py::test_parse_phase_start -x` | No - Wave 0 |
| AGNT-01 | Phase transitions emit phase_update SSE events | unit | `cd ai-python && python -m pytest tests/test_phase_manager.py -x` | No - Wave 0 |
| AGNT-01 | Auto-advance phases complete automatically | unit | `cd ai-python && python -m pytest tests/test_phase_manager.py::test_auto_advance -x` | No - Wave 0 |

### Sampling Rate
- **Per task commit:** `cd ai-python && python -m pytest tests/ -x -q`
- **Per wave merge:** `cd ai-python && python -m pytest tests/ -v`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `ai-python/tests/test_build_recovery.py` -- covers TOOL-03
- [ ] `ai-python/tests/test_phase_manager.py` -- covers AGNT-01 (phase transitions, events)
- [ ] Extend `ai-python/tests/test_parser.py` -- add guru-plan/phase-complete/phase-start cases

## Sources

### Primary (HIGH confidence)
- `backend-go/internal/services/llm.go` lines 546-624 -- `attemptBuildRecovery` exact retry logic, error prompt format, recursive retry
- `backend-go/internal/services/llm.go` lines 436-489 -- phase plan creation and phase transition handling
- `backend-go/internal/services/response_processor.go` lines 56-71 -- regex patterns for guru-plan, guru-phase-complete, guru-phase-start
- `backend-go/internal/services/response_processor.go` lines 138-179 -- phase tag parsing logic
- `backend-go/internal/repositories/phase_repo.go` -- CreatePhases, CompletePhase, GetCurrentPhase DB operations
- `backend-go/internal/routes/containers.go` lines 55-56 -- GET/PATCH phase endpoints
- `ai-python/src/tools/parser.py` -- existing guru-tag parsing (to extend)
- `ai-python/src/tools/models.py` -- existing data models (to extend)
- `ai-python/src/events/types.py` -- PhaseUpdateEventData already defined
- `ai-python/src/clients/backend_go.py` -- existing BackendGoClient (get_phases already exists)

### Secondary (MEDIUM confidence)
- None needed -- all information sourced from codebase

### Tertiary (LOW confidence)
- None

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- no new libraries needed, all existing
- Architecture: HIGH -- Go source provides exact logic to port; Python patterns established in phases 5-6
- Pitfalls: HIGH -- derived from concrete code analysis and Go/Python architectural differences

**Research date:** 2026-03-18
**Valid until:** 2026-04-18 (stable internal codebase, no external dependencies)
