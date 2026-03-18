---
phase: 08-multi-agent-orchestration
plan: 02
subsystem: ai-pipeline
tags: [multi-agent, orchestrator, sse, pipeline, agent-prompts]

requires:
  - phase: 08-multi-agent-orchestration/01
    provides: AgentConfig, ToolPlugin, ToolRegistry, build_agent_configs
provides:
  - AgentOrchestrator.run_pipeline for sequential multi-agent execution
  - PM, Architect, Engineer system prompt templates
  - Route dispatch for single vs multi pipeline
  - ToolRegistry populated at startup with FilesystemPlugin and ExecPlugin
affects: [09-frontend-multi-agent, chat-api, sse-streaming]

tech-stack:
  added: []
  patterns: [pipeline-factory-pattern, context-accumulation, per-agent-model-routing]

key-files:
  created:
    - ai-python/src/agents/orchestrator.py
    - ai-python/src/agents/prompts/pm.py
    - ai-python/src/agents/prompts/architect.py
    - ai-python/src/agents/prompts/engineer.py
    - ai-python/src/agents/prompts/__init__.py
    - ai-python/tests/test_orchestrator.py
  modified:
    - ai-python/src/agents/config.py
    - ai-python/src/api/models.py
    - ai-python/src/api/routes.py
    - ai-python/src/main.py
    - ai-python/tests/test_api_contract.py
    - ai-python/tests/test_streaming.py

key-decisions:
  - "Pipeline factory pattern in routes: both single and multi pipelines use same SSE event_generator"
  - "Context accumulation via dict with f-string formatting of agent prompts"
  - "Safe format kwargs: KeyError fallback for missing template placeholders"

patterns-established:
  - "Pipeline factory: route creates pipeline coroutine via factory function, event_generator is shared"
  - "Agent prompt templates use {project_context}, {pm_output}, {architect_output} placeholders"

requirements-completed: [AGNT-03, AGNT-04, LLM-04]

duration: 6min
completed: 2026-03-18
---

# Phase 8 Plan 2: Multi-Agent Orchestrator Summary

**AgentOrchestrator with PM->Architect->Engineer pipeline, per-agent SSE status events, context accumulation, and guru-tag execution from final agent only**

## Performance

- **Duration:** 6 min
- **Started:** 2026-03-18T09:52:46Z
- **Completed:** 2026-03-18T09:58:40Z
- **Tasks:** 2
- **Files modified:** 12

## Accomplishments
- AgentOrchestrator runs sequential agent pipeline with per-agent model routing and SSE status events
- Context accumulates between agents (PM output -> Architect, PM+Architect output -> Engineer)
- Guru-tags parsed and executed only from the final agent (Engineer) output
- Route dispatches single vs multi pipeline via ChatRequest.pipeline field
- ToolRegistry populated at startup with FilesystemPlugin and ExecPlugin
- 9 orchestrator tests covering status events, context handoff, model routing, guru-tag isolation, done event count

## Task Commits

Each task was committed atomically:

1. **Task 1: Agent prompts, orchestrator, ChatRequest pipeline field** - `1cd40c9` (feat)
2. **Task 2: Route wiring, lifespan setup, orchestrator tests** - `8b7b778` (feat)

## Files Created/Modified
- `ai-python/src/agents/orchestrator.py` - AgentOrchestrator class with run_pipeline method
- `ai-python/src/agents/prompts/pm.py` - PM system prompt template
- `ai-python/src/agents/prompts/architect.py` - Architect system prompt template
- `ai-python/src/agents/prompts/engineer.py` - Engineer system prompt with guru-tag reference
- `ai-python/src/agents/config.py` - Wired prompt constants into build_agent_configs
- `ai-python/src/api/models.py` - Added pipeline field to ChatRequest
- `ai-python/src/api/routes.py` - Pipeline factory dispatch for single/multi
- `ai-python/src/main.py` - ToolRegistry, agent configs, orchestrator in lifespan
- `ai-python/tests/test_orchestrator.py` - 9 tests for orchestrator behavior

## Decisions Made
- Pipeline factory pattern: route creates pipeline coroutine via factory function, shared event_generator avoids SSE plumbing duplication
- Context accumulation uses simple dict with f-string formatting of agent prompt templates
- Safe format kwargs with KeyError fallback ensures prompts with missing placeholders don't crash

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Fixed test fixtures missing orchestrator/agent_configs on app.state**
- **Found during:** Task 2 (route wiring)
- **Issue:** test_api_contract.py and test_streaming.py fixtures set up app.state without orchestrator and agent_configs, causing AttributeError
- **Fix:** Added mock orchestrator and agent_configs to both test fixture contract_app and app_with_mock_llm
- **Files modified:** ai-python/tests/test_api_contract.py, ai-python/tests/test_streaming.py
- **Verification:** Full test suite passes (216 tests)
- **Committed in:** 8b7b778 (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (1 blocking)
**Impact on plan:** Necessary fix for existing test compatibility. No scope creep.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Multi-agent pipeline fully operational via POST /api/chat/stream with pipeline="multi"
- Single-agent pipeline unchanged (default pipeline="single")
- Ready for Phase 9 frontend integration (multi-agent UI)

---
*Phase: 08-multi-agent-orchestration*
*Completed: 2026-03-18*
