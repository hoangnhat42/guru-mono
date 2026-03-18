---
phase: 02-llm-client-streaming
plan: 02
subsystem: api
tags: [httpx, openrouter, sse, tenacity, retry, streaming, llm]

# Dependency graph
requires:
  - phase: 02-llm-client-streaming/01
    provides: Pydantic models (OpenRouterMessage, OpenRouterStreamChunk), Settings with LLM config fields
provides:
  - OpenRouterClient with SSE streaming via stream_chat async generator
  - Custom exceptions (OpenRouterError, RateLimitError) for error classification
  - Retry logic (tenacity AsyncRetrying) for 429, ConnectError, ReadTimeout
  - FastAPI lifespan integration (app.state.llm_client)
affects: [03-sse-event-pipeline, 04-backend-go-bridge]

# Tech tracking
tech-stack:
  added: []
  patterns: [AsyncRetrying context manager for retrying async generators, SSE line parsing with keepalive/DONE handling]

key-files:
  created:
    - ai-python/src/llm/client.py
    - ai-python/src/llm/exceptions.py
    - ai-python/tests/test_llm_client.py
  modified:
    - ai-python/src/llm/__init__.py
    - ai-python/src/main.py

key-decisions:
  - "Used tenacity AsyncRetrying context manager (not decorator) to correctly retry async generators"
  - "Non-retryable status codes (400, 401, 403, 404) raise immediately; 502/503 are retryable like 429"

patterns-established:
  - "AsyncRetrying pattern: wrap async generator yield loop in `async for attempt in AsyncRetrying(...): with attempt:` block"
  - "SSE parsing: skip empty lines, skip : prefix keepalives, extract data: prefix, break on [DONE]"

requirements-completed: [LLM-05]

# Metrics
duration: 2min
completed: 2026-03-18
---

# Phase 2 Plan 2: OpenRouterClient with SSE Streaming and Retry Summary

**OpenRouterClient streams token chunks from OpenRouter chat completions API with tenacity retry on 429/ConnectError/ReadTimeout and immediate failure on 400/401**

## Performance

- **Duration:** 2 min
- **Started:** 2026-03-18T05:10:56Z
- **Completed:** 2026-03-18T05:13:07Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments
- OpenRouterClient.stream_chat async generator yields token strings from SSE stream
- Tenacity retry with exponential backoff (3 attempts) on rate limits, connection errors, read timeouts
- Non-retryable errors (400, 401) raise OpenRouterError immediately without retry
- Invalid JSON in SSE data lines logged and skipped gracefully
- Client lifecycle managed in FastAPI lifespan (created on startup, closed on shutdown)
- 8 comprehensive unit tests covering all streaming and retry behaviors

## Task Commits

Each task was committed atomically:

1. **Task 1 (RED): Tests for OpenRouterClient** - `c8a5b22` (test)
2. **Task 1 (GREEN): Implement OpenRouterClient** - `ba70c3e` (feat)
3. **Task 2: Integrate into FastAPI lifespan** - `edb7d43` (feat)

_TDD task had separate RED/GREEN commits_

## Files Created/Modified
- `ai-python/src/llm/client.py` - OpenRouterClient with stream_chat and retry logic
- `ai-python/src/llm/exceptions.py` - OpenRouterError and RateLimitError exception classes
- `ai-python/src/llm/__init__.py` - Package exports for client and exceptions
- `ai-python/src/main.py` - Lifespan integration creating/closing LLM client
- `ai-python/tests/test_llm_client.py` - 8 unit tests for streaming, retry, error handling

## Decisions Made
- Used tenacity AsyncRetrying context manager (not decorator) to correctly retry async generators that yield tokens
- Classified 502/503 as retryable alongside 429, while 400/401/403/404 are non-retryable

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- OpenRouterClient ready for use by SSE event pipeline (Phase 3)
- Client accessible via `app.state.llm_client` in any route handler
- All 15 tests pass (8 LLM client + 7 pre-existing)

---
*Phase: 02-llm-client-streaming*
*Completed: 2026-03-18*
