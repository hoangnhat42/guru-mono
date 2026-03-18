---
phase: 08-multi-agent-orchestration
plan: 01
subsystem: ai-agents
tags: [dataclass, abc, registry, openrouter, multi-agent]

# Dependency graph
requires:
  - phase: 02-llm-streaming
    provides: OpenRouterClient streaming infrastructure
  - phase: 05-tool-execution
    provides: ToolExecutor, GuruCommand, ExecResult models
provides:
  - AgentConfig frozen dataclass with per-role model routing
  - ToolPlugin ABC and ToolRegistry for extensible tool dispatch
  - FilesystemPlugin and ExecPlugin wrapping ToolExecutor
  - Per-agent model/temperature overrides in OpenRouterClient.stream_chat
affects: [08-02-orchestrator, 08-03-prompts, 09-advanced-features]

# Tech tracking
tech-stack:
  added: []
  patterns: [frozen-dataclass-config, abstract-plugin-registry, model-override-passthrough]

key-files:
  created:
    - ai-python/src/agents/__init__.py
    - ai-python/src/agents/config.py
    - ai-python/src/tools/plugin.py
    - ai-python/src/tools/registry.py
    - ai-python/src/tools/plugins/__init__.py
    - ai-python/src/tools/plugins/filesystem.py
    - ai-python/src/tools/plugins/exec.py
    - ai-python/tests/test_agents.py
    - ai-python/tests/test_plugins.py
  modified:
    - ai-python/src/config.py
    - ai-python/src/llm/client.py

key-decisions:
  - "Per-agent model fallback handled in build_agent_configs (not Settings validators)"
  - "ToolPlugin uses ABC with property-based name/description (not class attributes)"
  - "Plugins receive ToolExecutor in constructor (dependency injection, not global state)"

patterns-established:
  - "Frozen dataclass for immutable config objects (AgentConfig)"
  - "ABC + registry pattern for extensible tool plugins"
  - "Optional overrides with None default for backward-compatible API extension"

requirements-completed: [LLM-04, AGNT-04]

# Metrics
duration: 4min
completed: 2026-03-18
---

# Phase 8 Plan 1: Agent Foundation Types Summary

**AgentConfig frozen dataclass with per-role model routing, ToolPlugin ABC with registry-based dispatch, and OpenRouterClient model/temperature overrides**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-18T09:45:24Z
- **Completed:** 2026-03-18T09:49:24Z
- **Tasks:** 2
- **Files modified:** 11

## Accomplishments
- AgentConfig frozen dataclass with 8 fields (name, display_name, system_prompt, model, temperature, tools, max_turns, stream_to_client)
- build_agent_configs factory producing pm/architect/engineer configs with per-role model fallback
- ToolPlugin ABC, ToolResult dataclass, ToolRegistry with register/get/list_for_agent/list_all
- FilesystemPlugin and ExecPlugin wrapping existing ToolExecutor methods
- OpenRouterClient.stream_chat extended with optional model and temperature overrides
- 28 new tests, 207 total tests pass with zero regressions

## Task Commits

Each task was committed atomically:

1. **Task 1: Agent config types, Settings per-agent models, and OpenRouterClient model override**
   - `c463efc` (test: failing tests for AgentConfig, build_agent_configs, LLM overrides)
   - `8be0197` (feat: implement AgentConfig, per-agent Settings, LLM model overrides)

2. **Task 2: Tool plugin base class, registry, and filesystem/exec plugins**
   - `04f41fa` (test: failing tests for ToolPlugin, ToolRegistry, and plugins)
   - `c44823d` (feat: implement ToolPlugin ABC, ToolRegistry, and filesystem/exec plugins)

_TDD tasks each have two commits (RED test -> GREEN implementation)_

## Files Created/Modified
- `ai-python/src/agents/__init__.py` - Agent module init
- `ai-python/src/agents/config.py` - AgentConfig frozen dataclass and build_agent_configs factory
- `ai-python/src/tools/plugin.py` - ToolPlugin ABC and ToolResult dataclass
- `ai-python/src/tools/registry.py` - ToolRegistry with per-agent tool resolution
- `ai-python/src/tools/plugins/__init__.py` - Plugins package init
- `ai-python/src/tools/plugins/filesystem.py` - FilesystemPlugin wrapping ToolExecutor._execute_write
- `ai-python/src/tools/plugins/exec.py` - ExecPlugin wrapping ToolExecutor._execute_command
- `ai-python/src/config.py` - Added pm_model, architect_model, engineer_model fields
- `ai-python/src/llm/client.py` - Added model/temperature override params to stream_chat/_do_stream
- `ai-python/tests/test_agents.py` - 16 tests for AgentConfig, build_agent_configs, Settings, stream_chat overrides
- `ai-python/tests/test_plugins.py` - 12 tests for ToolPlugin, ToolResult, ToolRegistry, FilesystemPlugin, ExecPlugin

## Decisions Made
- Per-agent model fallback handled in build_agent_configs (`settings.pm_model or settings.openrouter_model`) rather than in Settings validators -- simpler, more explicit
- ToolPlugin uses ABC with `@property @abstractmethod` for name/description -- enforces implementation in subclasses
- Plugins receive ToolExecutor via constructor injection -- testable without global state
- Optional model/temperature overrides use `None` default for full backward compatibility

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- AgentConfig and ToolPlugin interfaces ready for Plan 02's orchestrator to consume
- System prompts are empty strings (Plan 02 adds real prompts)
- Registry pattern ready for add_dependency plugin in future plans

## Self-Check: PASSED

All 9 created files verified present. All 4 commit hashes verified in git log.

---
*Phase: 08-multi-agent-orchestration*
*Completed: 2026-03-18*
