---
phase: 02-llm-client-streaming
plan: 01
subsystem: api
tags: [pydantic, openrouter, sse, httpx, asyncio, event-bus]

# Dependency graph
requires:
  - phase: 01-project-scaffold
    provides: FastAPI app scaffold, config module, pyproject.toml, test infrastructure
provides:
  - OpenRouter Pydantic models (request/response/stream)
  - StreamEvent and EventType definitions
  - ConversationEventBus for async event streaming
  - ChatRequest and Attachment API models
  - OpenRouter config fields on Settings
affects: [02-llm-client-streaming, 03-sse-chat-endpoint]

# Tech tracking
tech-stack:
  added: [httpx, sse-starlette, tenacity, respx]
  patterns: [async-event-bus, pydantic-models-for-llm, strenum-event-types]

key-files:
  created:
    - ai-python/src/llm/__init__.py
    - ai-python/src/llm/models.py
    - ai-python/src/events/__init__.py
    - ai-python/src/events/types.py
    - ai-python/src/events/bus.py
  modified:
    - ai-python/pyproject.toml
    - ai-python/src/config.py
    - ai-python/src/api/models.py
    - ai-python/tests/conftest.py

key-decisions:
  - "httpx moved from dev to main deps (runtime requirement for LLM client)"
  - "EventBus uses asyncio.Queue with None sentinel for clean stream termination"

patterns-established:
  - "Pydantic models for all external API shapes (OpenRouter request/response)"
  - "StrEnum for event types ensuring type-safe string comparisons"
  - "ConversationEventBus pattern: emit -> async queue -> stream generator"

requirements-completed: [LLM-05, STRM-01, STRM-02]

# Metrics
duration: 2min
completed: 2026-03-18
---

# Phase 2 Plan 1: Models, Config & Event Bus Summary

**Pydantic models for OpenRouter LLM streaming, typed event system with ConversationEventBus, and runtime deps (httpx, sse-starlette, tenacity)**

## Performance

- **Duration:** 2 min
- **Started:** 2026-03-18T05:07:26Z
- **Completed:** 2026-03-18T05:09:02Z
- **Tasks:** 2
- **Files modified:** 9

## Accomplishments
- Runtime dependencies (httpx, sse-starlette, tenacity) added to pyproject.toml and installable
- OpenRouter request/response Pydantic models defined with stream chunk parsing support
- EventType StrEnum and StreamEvent model for typed SSE event contracts
- ConversationEventBus with async queue-based emit/stream pattern
- ChatRequest and Attachment API models for incoming chat requests
- OpenRouter config fields added to Settings (api_key, base_url, model, temperature, timeouts)
- Test fixtures updated with event_bus and mock_settings

## Task Commits

Each task was committed atomically:

1. **Task 1: Install dependencies and define all Pydantic models and config** - `fef574b` (feat)
2. **Task 2: Create ConversationEventBus and update test conftest** - `c6654de` (feat)

## Files Created/Modified
- `ai-python/pyproject.toml` - Added httpx, sse-starlette, tenacity deps; respx to dev
- `ai-python/src/config.py` - OpenRouter config fields (api_key, base_url, model, temperature, timeouts)
- `ai-python/src/llm/__init__.py` - Package marker
- `ai-python/src/llm/models.py` - OpenRouterRequest, OpenRouterStreamChunk and related models
- `ai-python/src/events/__init__.py` - Package marker
- `ai-python/src/events/types.py` - EventType StrEnum and StreamEvent model
- `ai-python/src/events/bus.py` - ConversationEventBus with async queue streaming
- `ai-python/src/api/models.py` - Added ChatRequest and Attachment models
- `ai-python/tests/conftest.py` - Added event_bus and mock_settings fixtures

## Decisions Made
- httpx moved from dev to main dependencies since it is now a runtime requirement for the LLM client
- EventBus uses asyncio.Queue with None sentinel for clean stream termination

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- All Pydantic models ready for Plan 02 (OpenRouter client) to import and use
- ConversationEventBus ready for Plan 03 (SSE endpoint) integration
- Config fields ready for OpenRouter API key injection via environment variables
- Test fixtures ready for mocking settings and event bus in downstream tests

---
*Phase: 02-llm-client-streaming*
*Completed: 2026-03-18*
