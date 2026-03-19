---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: milestone
status: completed
stopped_at: "Completed quick task 260319-fu3: Implement 7 AI pipeline optimizations"
last_updated: "2026-03-19T04:30:56.390Z"
last_activity: "2026-03-19 - Completed quick task 260319-dkc: Update AI instructions to frontend-first strategy"
progress:
  total_phases: 0
  completed_phases: 0
  total_plans: 0
  completed_plans: 0
  percent: 100
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-03-18)

**Core value:** Users can chat with an AI that understands their project context, generates working code, auto-fixes build errors, and guides them through phased development -- all streamed in real-time.
**Current focus:** v1.0 MVP shipped — planning next milestone

## Current Position

Phase: 9 of 9 (Sandbox & Knowledge Base)
Plan: 4 of 4 in current phase
Status: Complete
Last activity: 2026-03-19 - Completed quick task 260319-dkc: Update AI instructions to frontend-first strategy

Progress: [██████████] 100%

## Performance Metrics

**Velocity:**

- Total plans completed: 0
- Average duration: -
- Total execution time: 0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**

- Last 5 plans: -
- Trend: -

*Updated after each plan completion*
| Phase 01 P01 | 2min | 2 tasks | 11 files |
| Phase 01 P02 | 2min | 2 tasks | 4 files |
| Phase 02 P01 | 2min | 2 tasks | 9 files |
| Phase 02 P02 | 2min | 2 tasks | 5 files |
| Phase 02 P03 | 4min | 1 task  | 3 files |
| Phase 03 P01 | 5min | 3 tasks | 7 files |
| Phase 03 P02 | 5min | 2 tasks | 6 files |
| Phase 04 P01 | 3min | 2 tasks | 10 files |
| Phase 04 P02 | 4min | 2 tasks | 7 files |
| Phase 05 P01 | 3min | 1 tasks | 4 files |
| Phase 05 P02 | 3min | 2 tasks | 3 files |
| Phase 05 P03 | 3min | 2 tasks | 4 files |
| Phase 06 P01 | 2min | 2 tasks | 9 files |
| Phase 06 P02 | 3min | 2 tasks | 4 files |
| Phase 06 P03 | 5min | 2 tasks | 6 files |
| Phase 07 P02 | 3min | 2 tasks | 8 files |
| Phase 07 P03 | 3min | 1 task  | 6 files |
| Phase 07 P01 | 3min | 2 tasks | 5 files |
| Phase 08 P01 | 4min | 2 tasks | 11 files |
| Phase 08 P02 | 6min | 2 tasks | 12 files |
| Phase 09 P01 | 3min | 2 tasks | 5 files |
| Phase 09 P02 | 4min | 2 tasks | 7 files |
| Phase 09 P04 | 2min | 2 tasks | 4 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- [Roadmap]: 9-phase fine-granularity structure derived from 29 requirements across 6 categories
- [Roadmap]: Phases 1-7 achieve Go-parity; Phases 8-9 deliver Python-exclusive capabilities
- [Phase 01]: Added foreign_pre_chain to structlog ProcessorFormatter for stdlib logger support
- [Phase 01]: Healthcheck in docker-compose.yml only, not Dockerfile (avoids override confusion)
- [Phase 01]: Port 8100:8000 for ai-python; BACKEND_GO_URL uses container_name guru-ai-be
- [Phase 02]: httpx moved from dev to main deps (runtime requirement for LLM client)
- [Phase 02]: EventBus uses asyncio.Queue with None sentinel for clean stream termination
- [Phase 02]: Used tenacity AsyncRetrying context manager (not decorator) to correctly retry async generators
- [Phase 02]: Non-retryable status codes (400, 401, 403, 404) raise immediately; 502/503 are retryable like 429
- [Phase 02]: Pipeline emits 3 status stages: analyzing (start), planning (first token), ready (after stream)
- [Phase 02]: EventSourceResponse ping=10 matches Go backend keepalive interval
- [Phase 02]: Disconnect cleanup uses task.cancel() with finally block to prevent hanging coroutines
- [Phase 03]: serialization_alias (not alias) for camelCase output fields preserves snake_case Python attribute names
- [Phase 03]: model_dump(by_alias=True, exclude_none=True) as standard SSE event serialization pattern
- [Phase 03]: [DONE] signal is raw string not JSON-wrapped, matching Go backend behavior
- [Phase 03]: WebSocket handler uses simple dict-based message routing (not class hierarchy) for ping/cancel/invalidate
- [Phase 03]: Header middleware is a plain function (not ASGI middleware) -- route handlers call it explicitly
- [Phase 03]: API contract tests use dedicated fixture pattern (contract_app/mock_llm) matching existing test approach
- [Phase 04]: BackendGoClient returns empty defaults on error ([], '', {}) rather than raising
- [Phase 04]: InstructionLoader caches all files in memory at init, matching Go's approach
- [Phase 04]: Auth token forwarding is optional (empty string skips Authorization header)
- [Phase 04]: TTLCache from cachetools for project context (30s TTL, maxsize=10) matching Go's manual cache
- [Phase 04]: Keyword matching is per-request (NOT cached) to support dynamic context per message
- [Phase 04]: asyncio.gather with return_exceptions=True allows partial data on individual fetch failures
- [Phase 05]: Used stdlib dataclasses (not Pydantic) for GuruCommand/ProcessedResponse since internal-only
- [Phase 05]: Regex patterns ported exactly from Go response_processor.go with re.DOTALL for (?s) flag
- [Phase 05]: httpx request('DELETE', ..., json=...) for DELETE with JSON body (httpx.delete doesn't support json param)
- [Phase 05]: Backend-scope add-dependency uses exec_command('go get ...') instead of add_dependency endpoint
- [Phase 05]: db-push triggers backend stop+start cycle (same as _restart_backend)
- [Phase 05]: Pipeline processes tool calls (load_examples) BEFORE guru-tag parsing, matching Go order of operations
- [Phase 06]: Stdlib dataclasses for ChatSession/ChatMessage (internal types, not API models)
- [Phase 06]: Fire-and-forget persist_message catches all exceptions with structured logging
- [Phase 06]: MessageStore loads max 60 messages per session to bound memory
- [Phase 06]: Double-check locking for SessionManager cache: release lock during DB load, recheck after reacquiring
- [Phase 06]: 70/30 budget split in Condenser: 70% context window for messages, 30% reserved for response
- [Phase 06]: session_manager and condenser are optional pipeline params (None default) for backward compatibility
- [Phase 06]: Assistant message persisted BEFORE tool call processing for guaranteed persistence
- [Phase 07]: Recursive retry pattern for build recovery (attempt counter passed through recursion)
- [Phase 07]: Auto-advance detection queries get_phases at completion time (not cached)
- [Phase 07]: Missing phase defaults to non-auto-advance (safe fallback)
- [Phase 07]: create_phases sends phases list directly as JSON body (not wrapped in object)
- [Phase 07]: complete_phase uses PATCH /phases/{key} (not POST /phases/{key}/complete)
- [Phase 07]: Phase handling in pipeline placed outside has_commands block (phase tags can exist without writes)
- [Phase 07]: Build recovery triggers only on backend/ file writes, context cache re-invalidated after recovery
- [Phase 08]: Per-agent model fallback handled in build_agent_configs (not Settings validators)
- [Phase 08]: ToolPlugin uses ABC with property-based name/description (not class attributes)
- [Phase 08]: Plugins receive ToolExecutor in constructor (dependency injection, not global state)
- [Phase 08]: Optional model/temperature overrides use None default for backward-compatible API extension
- [Phase 08]: Pipeline factory pattern in routes: both single and multi pipelines use same SSE event_generator
- [Phase 08]: Context accumulation via dict with f-string formatting of agent prompts
- [Phase 08]: Safe format kwargs: KeyError fallback for missing template placeholders
- [Phase 09]: Lazy Docker client creation (on first execute, not in constructor)
- [Phase 09]: asyncio.to_thread wraps all blocking Docker SDK calls
- [Phase 09]: Language-to-image mapping dict for Python/JS/TS image selection
- [Phase 09]: Stdlib dataclasses for knowledge types (consistent with memory/types.py pattern)
- [Phase 09]: pgvector cosine similarity with IVFFlat index for vector search
- [Phase 09]: 60s TTL cache for keyword triggers with invalidation on write
- [Phase 09]: Text chunking splits on paragraph then sentence boundaries with 200-char overlap
- [Phase 09]: Stdlib dataclasses for knowledge types (consistent with memory/types.py pattern)
- [Phase 09]: Category validation as frozenset check before DB call (fast-fail pattern)
- [Phase 09]: Memory injected before examples/context in prompt assembly order
- [Phase quick]: Per-agent context filtering: PM gets phase/knowledge, architect adds file tree/status, engineer gets full context

### Pending Todos

None yet.

### Blockers/Concerns

- [Phase 3]: Exact Go SSE event schema field names need archaeology from backend-go source before implementation
- [Phase 4]: Backend-go internal API surface (which endpoints exist vs. need creation) must be validated
- [Phase 8]: OpenRouter model availability per agent role should be confirmed before planning

### Quick Tasks Completed

| # | Description | Date | Commit | Status | Directory |
|---|-------------|------|--------|--------|-----------|
| 260318-u28 | Migrate chat/LLM flow to forward 100% to AI-Python | 2026-03-18 | 028b24f | Verified | [260318-u28-migrate-chat-llm-flow-to-forward-100-to-](./quick/260318-u28-migrate-chat-llm-flow-to-forward-100-to-/) |
| 260318-un6 | Deploy and E2E test simple app creation through full GURU platform flow | 2026-03-18 | - | Verified | [260318-un6-deploy-and-e2e-test-simple-app-creation-](./quick/260318-un6-deploy-and-e2e-test-simple-app-creation-/) |
| 260318-uv5 | Selftest PROD with demo account - create todo app via AI-Python proxy | 2026-03-18 | - | Verified | [260318-uv5-selftest-prod-with-demo-account-create-t](./quick/260318-uv5-selftest-prod-with-demo-account-create-t/) |
| 260318-vr3 | Fix document knowledge retrieval - AI-Python client response format mismatch | 2026-03-18 | 2886acb | Verified | [260318-vr3-fix-document-knowledge-retrieval-ai-pyth](./quick/260318-vr3-fix-document-knowledge-retrieval-ai-pyth/) |
| 260319-70g | Fix project creation to only create, not auto-generate | 2026-03-19 | 08f9c14 | Verified | [260319-70g-fix-project-creation-to-only-create-not-](./quick/260319-70g-fix-project-creation-to-only-create-not-/) |
| 260319-7aw | Fix 404 on preview after project creation | 2026-03-19 | c5bb34e | Verified | [260319-7aw-investigate-404-on-preview-after-project](./quick/260319-7aw-investigate-404-on-preview-after-project/) |
| 260319-7mc | Move instructions/ from backend-go to ai-python | 2026-03-19 | bf0de76 | Verified | [260319-7mc-move-backend-go-instructions-to-ai-pytho](./quick/260319-7mc-move-backend-go-instructions-to-ai-pytho/) |
| 260319-7ry | Remove unused local template directories | 2026-03-19 | 106dc22 | Verified | [260319-7ry-remove-unused-local-template-directories](./quick/260319-7ry-remove-unused-local-template-directories/) |
| 260319-7w2 | Audit ai-python for unused Next.js code/references | 2026-03-19 | ea38707 | Verified | [260319-7w2-audit-ai-python-for-unused-code-logic-re](./quick/260319-7w2-audit-ai-python-for-unused-code-logic-re/) |
| 260319-87t | Fix image attachments not being sent to LLM | 2026-03-19 | f0889c2 | Verified | [260319-87t-fix-image-attachments-not-being-sent-to-](./quick/260319-87t-fix-image-attachments-not-being-sent-to-/) |
| 260319-8i5 | Remove frontend dead code and rename to frontend-react | 2026-03-19 | 8794336 | Needs Review | [260319-8i5-ki-m-tra-to-n-b-frontend-xem-c-deadcode-](./quick/260319-8i5-ki-m-tra-to-n-b-frontend-xem-c-deadcode-/) |
| 260319-89r | Fix all Next.js contamination + align instructions with templates | 2026-03-19 | 8e5a1ad | Verified | [260319-89r-fix-all-next-js-contamination-in-instruc](./quick/260319-89r-fix-all-next-js-contamination-in-instruc/) |
| 260319-8uy | Switch npm to bun for local and production | 2026-03-19 | 41255c8 | Verified | [260319-8uy-s-a-npm-th-nh-bun-d-ng-bun-cho-local-v-p](./quick/260319-8uy-s-a-npm-th-nh-bun-d-ng-bun-cho-local-v-p/) |
| 260319-9ay | Fix deploy.sh Docker build error (backend-go) | 2026-03-19 | 7f09eea | Verified | [260319-9ay-fix-deploy-sh-docker-build-error-backend](./quick/260319-9ay-fix-deploy-sh-docker-build-error-backend/) |
| 260319-9hp | Fix frontend Dockerfile bun install frozen-lockfile failure | 2026-03-19 | 7a92331 | | [260319-9hp-fix-frontend-dockerfile-bun-install-froz](./quick/260319-9hp-fix-frontend-dockerfile-bun-install-froz/) |
| 260319-9n8 | Fix preview showing 404 page after new project creation | 2026-03-19 | 0cae4e4 | | [260319-9n8-fix-preview-showing-404-page-after-new-p](./quick/260319-9n8-fix-preview-showing-404-page-after-new-p/) |
| 260319-cse | Embed FE/BE template repos into source code | 2026-03-19 | 9129a71 | | [260319-cse-embed-fe-be-template-repos-into-source-c](./quick/260319-cse-embed-fe-be-template-repos-into-source-c/) |
| 260319-d6q | Use env var in vite.config.ts, remove placeholder patching from process.go | 2026-03-19 | - | | [260319-d6q-use-env-var-in-vite-config-ts-instead-of](./quick/260319-d6q-use-env-var-in-vite-config-ts-instead-of/) |
| 260319-dfw | Fix redundant guru XML tag rendering during and after streaming | 2026-03-19 | 20cd3b2 | | [260319-dfw-fix-redundant-guru-xml-tag-rendering-dur](./quick/260319-dfw-fix-redundant-guru-xml-tag-rendering-dur/) |
| 260319-dkc | Update AI instructions to frontend-first strategy | 2026-03-19 | 778a8f3 | Verified | [260319-dkc-update-ai-instructions-to-frontend-first](./quick/260319-dkc-update-ai-instructions-to-frontend-first/) |
| 260319-ebk | Fix AI generating types first + add Excel parsing | 2026-03-19 | d3790d3 | | [260319-ebk-fix-ai-generating-types-first-instead-of](./quick/260319-ebk-fix-ai-generating-types-first-instead-of/) |
| 260319-ewz | Fix Excel upload: inject doc attachments into LLM, accept xlsx in KB | 2026-03-19 | c380804 | | [260319-ewz-fix-excel-upload-inject-document-attachm](./quick/260319-ewz-fix-excel-upload-inject-document-attachm/) |
| 260319-fu3 | Implement 7 AI pipeline optimizations | 2026-03-19 | 3ba623a | | [260319-fu3-implement-7-ai-pipeline-optimizations-st](./quick/260319-fu3-implement-7-ai-pipeline-optimizations-st/) |

## Session Continuity

Last session: 2026-03-19T04:30:56.355Z
Stopped at: Completed quick task 260319-fu3: Implement 7 AI pipeline optimizations
Resume file: None
