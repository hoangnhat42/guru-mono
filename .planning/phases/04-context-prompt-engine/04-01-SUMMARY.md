---
phase: 04-context-prompt-engine
plan: 01
subsystem: api
tags: [httpx, structlog, keyword-matching, context-loading, backend-go-client]

# Dependency graph
requires:
  - phase: 02-llm-streaming
    provides: httpx async HTTP client pattern and structlog logging
provides:
  - BackendGoClient: typed async HTTP client for 5 backend-go endpoints
  - InstructionLoader: keyword-triggered instruction file loading matching Go context_loader.go
  - Go-equivalent constants for context building (MAX_CONTEXT_CHARS, PRIORITY_FILES, FORBIDDEN_PATTERNS)
  - Docker-compose volume mount for instructions directory
affects: [04-context-prompt-engine plan 02, 05-chat-orchestrator]

# Tech tracking
tech-stack:
  added: [cachetools]
  patterns: [graceful-error-defaults, keyword-substring-matching, file-caching-at-init]

key-files:
  created:
    - ai-python/src/clients/__init__.py
    - ai-python/src/clients/backend_go.py
    - ai-python/src/prompts/__init__.py
    - ai-python/src/prompts/constants.py
    - ai-python/src/prompts/instruction_loader.py
    - ai-python/tests/test_backend_go_client.py
    - ai-python/tests/test_instruction_loader.py
  modified:
    - ai-python/pyproject.toml
    - ai-python/src/config.py
    - docker-compose.yml

key-decisions:
  - "BackendGoClient returns empty defaults on error ([], '', {}) rather than raising -- callers never need exception handling"
  - "InstructionLoader caches all files in memory at init, matching Go's approach for fast keyword matching"
  - "Auth token forwarding is optional (empty string skips Authorization header) to support both authed and unauthed calls"

patterns-established:
  - "Graceful error defaults: HTTP client methods return empty collections on failure, log warnings via structlog"
  - "Keyword substring matching: case-insensitive, first match per file wins, matching Go context_loader.go exactly"

requirements-completed: [LLM-01, LLM-06]

# Metrics
duration: 3min
completed: 2026-03-18
---

# Phase 4 Plan 1: Data Fetching Foundation Summary

**BackendGoClient for 5 backend-go endpoints and InstructionLoader with keyword-triggered file matching, ported from Go context_loader.go**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-18T07:32:43Z
- **Completed:** 2026-03-18T07:35:59Z
- **Tasks:** 2
- **Files modified:** 10

## Accomplishments
- BackendGoClient provides typed async methods for file-tree, file-content, backend-status, phases, and documents endpoints
- InstructionLoader loads guru_core.txt and all example/context files at init, with keyword matching identical to Go's ContextLoader (13 example triggers, 8 context triggers)
- Go constants faithfully ported: MAX_CONTEXT_CHARS=30000, MAX_SINGLE_FILE_CHARS=6000, MAX_FILE_TREE_CHARS=4000, plus PRIORITY_FILES and FORBIDDEN_PATTERNS
- Docker-compose volume mount makes backend-go/instructions available to ai-python container as read-only
- 26 tests covering client error handling, auth token forwarding, keyword matching, content assembly

## Task Commits

Each task was committed atomically:

1. **Task 1: Add cachetools dependency, config fields, and docker-compose volume mount** - `d4813ed` (chore)
2. **Task 2: Create BackendGoClient, InstructionLoader, constants, and tests** - `5dcdadb` (feat)

## Files Created/Modified
- `ai-python/src/clients/backend_go.py` - Typed async HTTP client for backend-go with graceful error handling
- `ai-python/src/prompts/instruction_loader.py` - Keyword-triggered instruction file loading matching Go context_loader.go
- `ai-python/src/prompts/constants.py` - Go-equivalent constants for context building
- `ai-python/tests/test_backend_go_client.py` - 12 tests for BackendGoClient (success, error, auth)
- `ai-python/tests/test_instruction_loader.py` - 14 tests for InstructionLoader (triggers, matching, assembly)
- `ai-python/pyproject.toml` - Added cachetools dependency
- `ai-python/src/config.py` - Added instructions_path setting
- `docker-compose.yml` - Added instructions volume mount to ai-python service

## Decisions Made
- BackendGoClient returns empty defaults on error rather than raising -- simplifies caller code
- InstructionLoader caches all files in memory at init (matching Go approach) for fast keyword matching
- Auth token forwarding is optional (empty string skips Authorization header)

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- BackendGoClient and InstructionLoader are ready for ContextBuilder (Plan 02) to compose them into full context assembly
- All trigger maps match Go exactly (13 example, 8 context), ensuring feature parity

## Self-Check: PASSED

All 7 created files verified present. Both commits (d4813ed, 5dcdadb) verified in git log. 26/26 tests passing.

---
*Phase: 04-context-prompt-engine*
*Completed: 2026-03-18*
