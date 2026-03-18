---
phase: 04-context-prompt-engine
plan: 02
subsystem: ai, prompts
tags: [asyncio, cachetools, TTLCache, context-building, parallel-fetch, sse]

# Dependency graph
requires:
  - phase: 04-context-prompt-engine/01
    provides: BackendGoClient, InstructionLoader, constants
provides:
  - ContextBuilder with parallel backend-go fetches and TTL caching
  - Context-aware chat pipeline (replaces hardcoded system prompt)
  - Auth token forwarding from HTTP request through to backend-go
affects: [05-tool-execution, 06-phase-pipeline, 08-agent-orchestration]

# Tech tracking
tech-stack:
  added: [cachetools.TTLCache]
  patterns: [asyncio.gather for parallel data fetching, TTL cache keyed by container_id, per-request keyword matching]

key-files:
  created:
    - ai-python/src/prompts/context_builder.py
    - ai-python/tests/test_context_builder.py
  modified:
    - ai-python/src/main.py
    - ai-python/src/llm/pipeline.py
    - ai-python/src/api/routes.py
    - ai-python/tests/test_streaming.py
    - ai-python/tests/test_api_contract.py

key-decisions:
  - "TTLCache from cachetools for project context (30s TTL, maxsize=10) matching Go's manual cache"
  - "Keyword matching is per-request (NOT cached) to support dynamic context per message"
  - "Auth token extracted from Authorization header and forwarded through pipeline to backend-go"
  - "Exception handling via isinstance(result, BaseException) after asyncio.gather with return_exceptions=True"

patterns-established:
  - "Parallel backend-go fetching: asyncio.gather with return_exceptions=True and empty-default fallback"
  - "Context assembly order: core -> examples -> context -> file tree -> file contents -> backend status -> phases -> KB"
  - "Mock context_builder fixture pattern for tests needing app.state.context_builder"

requirements-completed: [LLM-01, LLM-02, LLM-06]

# Metrics
duration: 4min
completed: 2026-03-18
---

# Phase 4 Plan 2: Context Builder Summary

**ContextBuilder with parallel backend-go fetches, 30s TTL cache, Go-matching prompt assembly, and full pipeline integration**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-18T07:38:37Z
- **Completed:** 2026-03-18T07:42:37Z
- **Tasks:** 2
- **Files modified:** 7

## Accomplishments
- ContextBuilder assembles context-aware system prompts in exact Go order (core -> examples -> context -> file tree -> file contents -> backend status -> phases -> KB)
- Parallel backend-go data fetching via asyncio.gather with graceful exception handling
- TTL cache (30s, maxsize=10) for project context with per-request keyword matching
- Full pipeline integration: LLM responses are now project-aware with file tree, file contents, backend status, phase context, and keyword-triggered instructions

## Task Commits

Each task was committed atomically:

1. **Task 1: Create ContextBuilder with parallel fetching, smart context, and TTL cache** - `f291033` (feat)
2. **Task 2: Integrate ContextBuilder into pipeline, routes, and lifespan** - `5dfc664` (feat)

## Files Created/Modified
- `ai-python/src/prompts/context_builder.py` - ContextBuilder with parallel fetching, caching, and Go-matching prompt assembly
- `ai-python/tests/test_context_builder.py` - 10 tests covering assembly order, caching, parallelism, forbidden filtering, truncation
- `ai-python/src/main.py` - Lifespan creates BackendGoClient, InstructionLoader, ContextBuilder at startup
- `ai-python/src/llm/pipeline.py` - Pipeline uses context_builder.build_system_prompt instead of hardcoded prompt
- `ai-python/src/api/routes.py` - Extracts auth token from Authorization header, passes to pipeline
- `ai-python/tests/test_streaming.py` - Added mock_context_builder fixture
- `ai-python/tests/test_api_contract.py` - Added mock_context_builder fixture

## Decisions Made
- Used cachetools.TTLCache instead of manual cache implementation (matches Go's TTL semantics with less code)
- Keyword matching runs per-request outside cache to support different context per user message
- Auth token forwarding is optional (empty string skips Authorization header in backend-go calls)
- asyncio.gather with return_exceptions=True allows partial data on individual fetch failures

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed priority ordering test to check file contents section only**
- **Found during:** Task 1 (test_smart_context_priority_ordering)
- **Issue:** Test was checking priority file ordering across the full prompt, but file names appear first in the file tree section (which preserves directory order, not priority order)
- **Fix:** Updated test to extract and check only the PROJECT FILE CONTENTS section
- **Files modified:** ai-python/tests/test_context_builder.py
- **Verification:** Test passes correctly
- **Committed in:** f291033 (Task 1 commit)

---

**Total deviations:** 1 auto-fixed (1 bug)
**Impact on plan:** Minor test adjustment for correctness. No scope creep.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Context-aware prompts are fully operational for Phase 5 (tool execution)
- ContextBuilder.invalidate() is ready for WebSocket invalidate_context commands
- Pipeline accepts auth_token for authenticated backend-go calls
- 83 tests pass with zero regressions

---
*Phase: 04-context-prompt-engine*
*Completed: 2026-03-18*
