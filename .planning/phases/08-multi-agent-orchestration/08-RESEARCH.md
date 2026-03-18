# Phase 8: Multi-Agent Orchestration - Research

**Researched:** 2026-03-18
**Domain:** Multi-agent pipeline orchestration, model routing, plugin system
**Confidence:** HIGH

## Summary

Phase 8 introduces a PM-Architect-Engineer agent pipeline into the existing ai-python service. The current codebase already has a working single-agent chat pipeline (`run_chat_pipeline` in `src/llm/pipeline.py`) that streams via SSE through `ConversationEventBus`, executes guru-tags via `ToolExecutor`, and manages sessions. The multi-agent system must layer on top of this without breaking existing single-agent chat.

The reference implementation in beguru-ai (`src/agents/team.py`) provides a proven PM->Architect->Engineer->QA->Reviewer workflow. However, beguru-ai uses Agno framework and batch (non-streaming) execution. GURU's ai-python requires streaming SSE output per agent and custom guru-tag tool execution -- so the agent orchestration must be built custom (as mandated by PROJECT.md's "no generic agent framework" constraint).

**Primary recommendation:** Build a lightweight orchestrator that sequentially runs stateless agent configs through the existing `OpenRouterClient.stream_chat()`, emitting per-agent status events on the existing `ConversationEventBus`. Each agent is a frozen dataclass (system prompt + model + tools + temperature). The orchestrator manages handoffs by passing accumulated context (prior agent outputs) as messages to the next agent.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| AGNT-03 | AI service orchestrates multi-agent pipeline (PM -> Architect -> Engineer) for structured code generation | Orchestrator pattern with sequential agent execution, per-agent SSE status events, context accumulation between handoffs |
| AGNT-04 | AI service provides extensible plugin/tool system for agent capabilities (filesystem, git, MCP) | Tool registry pattern with per-agent tool sets, ToolPlugin base class, registration mechanism |
| LLM-04 | AI service routes different agent roles to different LLM models via OpenRouter | Per-agent model config in Settings, OpenRouterClient accepting model override per call |
</phase_requirements>

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| dataclasses (stdlib) | N/A | Agent config definitions | Frozen dataclasses for immutable agent specs -- matches project pattern (Phase 5, 6 used stdlib dataclasses for internal types) |
| pydantic | 2.x (existing) | Plugin/tool contracts, validation | Already in use throughout the project |
| asyncio (stdlib) | N/A | Async orchestration | Already the concurrency model for the entire service |
| structlog | existing | Structured logging per agent | Already in use throughout the project |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| httpx | existing | OpenRouter API calls per model | Already used by OpenRouterClient |
| tenacity | existing | Retry logic for LLM calls | Already wired into OpenRouterClient |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Custom orchestrator | LangGraph/CrewAI | PROJECT.md explicitly prohibits generic frameworks; GURU's guru-tag tool system and SSE streaming are too domain-specific |
| Frozen dataclasses | Pydantic models | Dataclasses are lighter for internal-only types; project convention from Phase 5/6 |
| Per-call model override | Multiple OpenRouterClient instances | Single client with model override is simpler; avoids managing multiple httpx connection pools |

**Installation:**
```bash
# No new dependencies needed -- all libraries are already in the project
```

## Architecture Patterns

### Recommended Project Structure
```
ai-python/src/
  agents/
    __init__.py
    config.py          # AgentConfig frozen dataclass, AGENT_CONFIGS dict
    orchestrator.py    # AgentOrchestrator - runs PM->Architect->Engineer pipeline
    prompts/
      __init__.py
      pm.py            # PM system prompt template
      architect.py     # Architect system prompt template
      engineer.py      # Engineer system prompt template
  tools/
    registry.py        # ToolRegistry - register/lookup plugins by name
    plugin.py          # ToolPlugin base class
    plugins/
      __init__.py
      filesystem.py    # File ops plugin (wraps existing ToolExecutor)
      exec.py          # Command execution plugin
      phase.py         # Phase pipeline plugin
  llm/
    client.py          # Updated: stream_chat accepts optional model override
  config.py            # Updated: per-agent model settings
```

### Pattern 1: Stateless Agent Config (Frozen Dataclass)
**What:** Each agent role is an immutable configuration specifying system prompt, model, temperature, allowed tools, and max turns. No mutable state in the agent itself.
**When to use:** Always -- every agent role (PM, Architect, Engineer) is defined this way.
**Why:** Proven by beguru-ai reference and OpenHands SDK. Enables safe reuse across conversations, trivial testing, and clean handoffs.

```python
from dataclasses import dataclass

@dataclass(frozen=True)
class AgentConfig:
    """Immutable agent role specification."""
    name: str                          # "pm", "architect", "engineer"
    display_name: str                  # "Product Manager", "System Architect", "Software Engineer"
    system_prompt_template: str        # Jinja2 or f-string template
    model: str                         # OpenRouter model ID, e.g. "anthropic/claude-sonnet-4"
    temperature: float = 0.7
    tools: tuple[str, ...] = ()        # Tool plugin names from registry
    max_turns: int = 1                 # Max LLM calls for this agent (1 for PM/Architect, more for Engineer)
    stream_to_client: bool = True      # Whether tokens are streamed to frontend

PM_AGENT = AgentConfig(
    name="pm",
    display_name="Product Manager",
    system_prompt_template="...",
    model="anthropic/claude-sonnet-4",  # configured via Settings
    tools=("analyze_request",),
    max_turns=1,
)
```

### Pattern 2: Sequential Orchestrator with Context Accumulation
**What:** The orchestrator runs agents in sequence. Each agent's output becomes input context for the next agent. Status events are emitted at each handoff.
**When to use:** For complex project creation requests that need multi-agent decomposition.
**Why:** beguru-ai's `CodingTeam.execute_project()` follows exactly this pattern. Each step passes its result to the next.

```python
class AgentOrchestrator:
    async def run_pipeline(
        self,
        request: ChatRequest,
        bus: ConversationEventBus,
        pipeline: list[AgentConfig],
        context: dict,
    ) -> None:
        accumulated = {}
        for agent_config in pipeline:
            await bus.emit("status", StatusEventData(
                status=f"agent_{agent_config.name}",
                message=f"{agent_config.display_name} is working...",
            ))
            result = await self._run_agent(agent_config, bus, context, accumulated)
            accumulated[agent_config.name] = result
        # After all agents, execute guru-tags from engineer output
```

### Pattern 3: Model Override Per Stream Call
**What:** `OpenRouterClient.stream_chat()` accepts an optional `model` parameter that overrides the default model for that call.
**When to use:** When the orchestrator needs to route different agents to different models.
**Why:** Avoids creating multiple client instances. The beguru-ai reference uses `AgentModelConfig.get_model_for_role(role)` for per-agent routing.

```python
# Updated OpenRouterClient.stream_chat signature
async def stream_chat(
    self,
    messages: list[dict[str, str]],
    model: str | None = None,        # Override default model
    temperature: float | None = None, # Override default temperature
) -> AsyncIterator[str]:
    ...
```

### Pattern 4: Tool Plugin Registry
**What:** Tools are registered as named plugins. Each agent config specifies which tool names it can use. The registry resolves names to executable plugin instances.
**When to use:** For extensible agent capabilities (AGNT-04).
**Why:** Decouples tool definitions from agents. New tools (git, MCP, etc.) can be added without modifying agent code.

```python
class ToolPlugin:
    """Base class for tool plugins."""
    name: str
    description: str

    async def execute(self, params: dict) -> dict:
        raise NotImplementedError

class ToolRegistry:
    def __init__(self):
        self._plugins: dict[str, ToolPlugin] = {}

    def register(self, plugin: ToolPlugin) -> None:
        self._plugins[plugin.name] = plugin

    def get(self, name: str) -> ToolPlugin | None:
        return self._plugins.get(name)

    def get_for_agent(self, agent_config: AgentConfig) -> list[ToolPlugin]:
        return [self._plugins[n] for n in agent_config.tools if n in self._plugins]
```

### Pattern 5: Per-Agent SSE Status Events
**What:** The frontend receives status events identifying which agent is active. This enables UI to show "PM is analyzing...", "Architect is designing...", "Engineer is implementing...".
**When to use:** At every agent transition in the pipeline.
**Why:** The existing SSE `status` event type already supports arbitrary status strings. No frontend contract changes needed -- just new status values.

```python
# New status values for multi-agent (extend existing status enum)
# "agent_pm"        -> PM agent active
# "agent_architect" -> Architect agent active
# "agent_engineer"  -> Engineer agent active
# Frontend can display these with appropriate messaging
```

### Anti-Patterns to Avoid

- **Shared mutable state between agents:** Agents must not share memory. Use message-passing (accumulated context dict) through the orchestrator. beguru-ai's `_workflow_state` is the single source of truth, managed by `CodingTeam`, not individual agents.

- **Creating separate OpenRouterClient per agent:** One client, model-per-call override. Multiple clients waste connection pool resources and complicate shutdown.

- **Streaming guru-tag parsing mid-token:** Buffer full agent response, then parse. This is already the established pattern from Phase 5. Multi-agent does not change this.

- **Blocking pipeline on tool execution results to feed back to same agent:** For v1, each agent gets one turn (except Engineer which may get build-recovery retries). Multi-turn agent loops are v2 (AGNT-05).

- **Using Agno/LangChain/CrewAI:** beguru-ai uses Agno but fights it constantly (see the triple try-except in Team init, the `run_agent` bypass of Agno's model routing). Custom is cleaner for GURU's specific needs.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| LLM API calls with retry | Custom HTTP client | Existing `OpenRouterClient` with model override | Already battle-tested with tenacity retry, rate limiting |
| SSE streaming to frontend | New event system | Existing `ConversationEventBus` | Already handles serialization, sentinel, disconnect |
| Guru-tag parsing | New parser | Existing `parse_guru_tags` | Regex patterns ported from Go, handles all tag types |
| Tool execution | New executor | Existing `ToolExecutor` wrapped in a plugin | File write, exec, dependency, db-push already working |
| Build recovery | New recovery loop | Existing `BuildRecoveryService` | Recursive retry pattern already proven |
| Session management | Agent-specific sessions | Existing `SessionManager` | LRU cache, DB persistence, condensation already working |

**Key insight:** 80% of multi-agent infrastructure already exists. The pipeline, event bus, tool executor, and build recovery are all reusable. Phase 8 adds an orchestration layer on top and model routing per call.

## Common Pitfalls

### Pitfall 1: Breaking Existing Single-Agent Chat
**What goes wrong:** Multi-agent code path interferes with the working `/api/chat/stream` endpoint.
**Why it happens:** Trying to refactor `run_chat_pipeline` to handle both modes.
**How to avoid:** Create `run_multi_agent_pipeline` as a SEPARATE function. The route handler decides which pipeline to invoke based on request context (e.g., a `pipeline` field or heuristic). Keep `run_chat_pipeline` untouched.
**Warning signs:** Existing chat tests break, simple chat requests start emitting agent status events.

### Pitfall 2: Context Window Overflow Between Agents
**What goes wrong:** Accumulated context from PM + Architect exceeds the Engineer's model context window.
**Why it happens:** Naively appending full prior agent outputs as messages.
**How to avoid:** Summarize or extract key decisions from each agent's output before passing to the next. PM output should be condensed to requirements list. Architect output to key design decisions and file structure. Engineer gets structured context, not raw conversation.
**Warning signs:** Engineer model returns truncated or confused output.

### Pitfall 3: Model Configuration Drift
**What goes wrong:** Settings define model X for engineer, but the code uses default model.
**Why it happens:** Forgetting to pass model override in the stream_chat call.
**How to avoid:** Orchestrator resolves model from `AgentConfig.model` and ALWAYS passes it explicitly to `stream_chat()`.
**Warning signs:** All agents use the same model despite different config values.

### Pitfall 4: Lost SSE Stream on Agent Handoff
**What goes wrong:** Frontend sees stream end after first agent, doesn't receive subsequent agents' output.
**Why it happens:** Emitting `done` event between agents, which triggers the sentinel and closes the bus.
**How to avoid:** Only emit `done` after the FINAL agent completes. Between agents, emit `status` events only. The bus sentinel (`None`) should only be pushed once at the very end.
**Warning signs:** Frontend shows PM output then stops, never shows Architect/Engineer output.

### Pitfall 5: Plugin System Over-Engineering
**What goes wrong:** Building a complex plugin discovery/loading system before any plugins exist beyond the existing tools.
**Why it happens:** Designing for extensibility before having real extension needs.
**How to avoid:** Start with a simple dict-based registry. Wrap existing `ToolExecutor` commands as plugins. Add plugin discovery mechanisms only when actual new plugins (git, MCP) are needed in Phase 9+.
**Warning signs:** Plugin loading code is longer than all plugin implementations combined.

## Code Examples

### Example 1: Agent Config Definitions with Settings Integration

```python
# src/agents/config.py
from dataclasses import dataclass
from src.config import Settings

@dataclass(frozen=True)
class AgentConfig:
    name: str
    display_name: str
    system_prompt: str
    model: str
    temperature: float = 0.7
    tools: tuple[str, ...] = ()
    max_turns: int = 1
    stream_to_client: bool = True

def build_agent_configs(settings: Settings) -> dict[str, AgentConfig]:
    """Build agent configs from settings. Called once at startup."""
    return {
        "pm": AgentConfig(
            name="pm",
            display_name="Product Manager",
            system_prompt=PM_SYSTEM_PROMPT,
            model=settings.pm_model,
            temperature=0.7,
            tools=("analyze_request",),
        ),
        "architect": AgentConfig(
            name="architect",
            display_name="System Architect",
            system_prompt=ARCHITECT_SYSTEM_PROMPT,
            model=settings.architect_model,
            temperature=0.7,
            tools=("design_system",),
        ),
        "engineer": AgentConfig(
            name="engineer",
            display_name="Software Engineer",
            system_prompt=ENGINEER_SYSTEM_PROMPT,
            model=settings.engineer_model,
            temperature=0.7,
            tools=("write_file", "exec_command", "add_dependency"),
            max_turns=3,  # Allow retries for build recovery
        ),
    }
```

### Example 2: Model Override in OpenRouterClient

```python
# Updated stream_chat in src/llm/client.py
async def stream_chat(
    self,
    messages: list[dict[str, str]],
    model: str | None = None,
    temperature: float | None = None,
) -> AsyncIterator[str]:
    """Stream with optional model/temperature override."""
    async for attempt in AsyncRetrying(...):
        with attempt:
            async for token in self._do_stream(
                messages,
                model=model or self._model,
                temperature=temperature if temperature is not None else self._temperature,
            ):
                yield token
```

### Example 3: Orchestrator Core Loop

```python
# src/agents/orchestrator.py
class AgentOrchestrator:
    def __init__(
        self,
        client: OpenRouterClient,
        context_builder: ContextBuilder,
        tool_executor: ToolExecutor,
        tool_registry: ToolRegistry,
    ):
        self._client = client
        self._context_builder = context_builder
        self._tool_executor = tool_executor
        self._tool_registry = tool_registry

    async def run_pipeline(
        self,
        agents: list[AgentConfig],
        bus: ConversationEventBus,
        request: ChatRequest,
        auth_token: str = "",
    ) -> None:
        context = {"user_request": request.message, "container_id": request.container_id}

        # Build project context once
        system_context = await self._context_builder.build_system_prompt(
            container_id=request.container_id,
            user_message=request.message,
            auth_token=auth_token,
        )
        context["project_context"] = system_context

        for i, agent in enumerate(agents):
            is_last = (i == len(agents) - 1)
            await bus.emit("status", StatusEventData(
                status=f"agent_{agent.name}",
                message=f"{agent.display_name} is working...",
            ))

            messages = self._build_messages(agent, context)

            # Stream agent response
            response_parts = []
            async for token in self._client.stream_chat(
                messages, model=agent.model, temperature=agent.temperature
            ):
                response_parts.append(token)
                if agent.stream_to_client:
                    await bus.emit("assistant", AssistantEventData(content=token))

            full_response = "".join(response_parts)
            context[f"{agent.name}_output"] = full_response

            # Only parse and execute guru-tags from engineer (last agent)
            if is_last:
                processed = parse_guru_tags(full_response)
                if processed.has_commands:
                    await self._execute_commands(bus, request, processed, auth_token)
```

### Example 4: Tool Plugin Base and Registry

```python
# src/tools/plugin.py
from abc import ABC, abstractmethod
from dataclasses import dataclass

@dataclass
class ToolResult:
    success: bool
    output: str
    data: dict | None = None

class ToolPlugin(ABC):
    """Base class for extensible tool plugins."""

    @property
    @abstractmethod
    def name(self) -> str: ...

    @property
    @abstractmethod
    def description(self) -> str: ...

    @abstractmethod
    async def execute(self, params: dict, context: dict) -> ToolResult: ...

# src/tools/registry.py
class ToolRegistry:
    def __init__(self):
        self._plugins: dict[str, ToolPlugin] = {}

    def register(self, plugin: ToolPlugin) -> None:
        self._plugins[plugin.name] = plugin

    def get(self, name: str) -> ToolPlugin | None:
        return self._plugins.get(name)

    def list_for_agent(self, agent: AgentConfig) -> list[ToolPlugin]:
        return [self._plugins[n] for n in agent.tools if n in self._plugins]

    def list_all(self) -> list[str]:
        return list(self._plugins.keys())
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Single monolithic LLM call | Multi-agent pipeline (PM->Architect->Engineer) | beguru-ai reference | Better structured output, role-specific reasoning |
| One model for all tasks | Per-role model routing via OpenRouter | beguru-ai settings.py | Cost optimization (cheap model for PM, expensive for Engineer) |
| Framework-based agents (Agno) | Custom lightweight agents | beguru-ai fighting Agno's model routing | Simpler, no framework baggage |
| Batch execution (no streaming per agent) | Streamed SSE per agent with status events | This phase | Real-time user visibility into multi-agent progress |

**Deprecated/outdated:**
- beguru-ai's use of Agno `Team` and `Workflow` classes: The reference code shows triple try-except blocks trying to make Agno work. The actual agent execution bypasses Agno entirely (`run_agent` -> `_run_with_openrouter`). This validates the "no framework" decision.

## Open Questions

1. **Pipeline Trigger Heuristic**
   - What we know: Some requests need multi-agent (project creation), others need single-agent (simple chat).
   - What's unclear: How to detect which pipeline to use. Options: explicit API field from frontend, keyword heuristic, always multi-agent for container-attached requests.
   - Recommendation: Add optional `pipeline: "single" | "multi"` field to ChatRequest. Default to "single" for backward compatibility. Frontend can set "multi" for project creation flows.

2. **Per-Agent Model Defaults**
   - What we know: beguru-ai uses claude-opus-4.5 for PM/Architect/Reviewer, gpt-5.2 for Engineer, gemini-3-pro for QA.
   - What's unclear: Which specific models are available on the project's OpenRouter account and their cost profile.
   - Recommendation: Make all models configurable via Settings (env vars). Use reasonable defaults: claude-sonnet for PM/Architect (good at planning), the project's current default model for Engineer (already proven for code gen).

3. **Agent Prompt Templates**
   - What we know: beguru-ai has detailed agent-specific prompts (PM_SYSTEM_PROMPT, ARCHITECT_SYSTEM_PROMPT, etc.).
   - What's unclear: How much of beguru-ai's prompts apply to GURU's container-based context (they target standalone code generation, not in-container editing).
   - Recommendation: Write GURU-specific prompts that include container context, guru-tag instructions, and phase awareness. Use beguru-ai prompts as structural reference only.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | pytest + pytest-asyncio |
| Config file | ai-python/pyproject.toml (existing) |
| Quick run command | `cd ai-python && python -m pytest tests/ -x -q` |
| Full suite command | `cd ai-python && python -m pytest tests/ -v` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| AGNT-03 | Orchestrator runs PM->Architect->Engineer pipeline | unit | `cd ai-python && python -m pytest tests/test_orchestrator.py -x` | No - Wave 0 |
| AGNT-03 | Per-agent status events emitted on bus | unit | `cd ai-python && python -m pytest tests/test_orchestrator.py::test_status_events -x` | No - Wave 0 |
| AGNT-03 | Context accumulates between agent handoffs | unit | `cd ai-python && python -m pytest tests/test_orchestrator.py::test_context_handoff -x` | No - Wave 0 |
| AGNT-04 | Tool plugins register and resolve by name | unit | `cd ai-python && python -m pytest tests/test_tool_registry.py -x` | No - Wave 0 |
| AGNT-04 | Agent config restricts available tools | unit | `cd ai-python && python -m pytest tests/test_tool_registry.py::test_agent_tools -x` | No - Wave 0 |
| LLM-04 | stream_chat accepts model override | unit | `cd ai-python && python -m pytest tests/test_client.py::test_model_override -x` | No - Wave 0 |
| LLM-04 | Different agents use different models | integration | `cd ai-python && python -m pytest tests/test_orchestrator.py::test_model_routing -x` | No - Wave 0 |

### Sampling Rate
- **Per task commit:** `cd ai-python && python -m pytest tests/ -x -q`
- **Per wave merge:** `cd ai-python && python -m pytest tests/ -v`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/test_orchestrator.py` -- covers AGNT-03 (pipeline, status events, context handoff)
- [ ] `tests/test_tool_registry.py` -- covers AGNT-04 (plugin registration, per-agent tools)
- [ ] `tests/test_client.py` update -- covers LLM-04 (model override in stream_chat)

## Sources

### Primary (HIGH confidence)
- beguru-ai `src/agents/team.py` -- Working PM->Architect->Engineer pipeline orchestration
- beguru-ai `src/agents/base.py` -- Agent base class with OpenRouter model routing per role
- beguru-ai `src/config/settings.py` -- Per-role model configuration pattern
- Existing ai-python codebase -- `pipeline.py`, `client.py`, `bus.py`, `executor.py`, `config.py`

### Secondary (MEDIUM confidence)
- ARCHITECTURE.md research -- Stateless agent pattern, event bus pattern, anti-patterns
- FEATURES.md research -- Multi-agent as key differentiator, dependency ordering
- OpenHands codeact_agent.py (V0, deprecated) -- Agent + tool registration pattern

### Tertiary (LOW confidence)
- OpenHands SDK V1 (not directly inspected, referenced from ARCHITECTURE.md)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - No new dependencies needed; all patterns use existing libraries
- Architecture: HIGH - beguru-ai reference validates PM->Architect->Engineer flow; existing pipeline provides foundation
- Pitfalls: HIGH - Derived from actual issues observed in beguru-ai code (framework fights, model routing bypass)

**Research date:** 2026-03-18
**Valid until:** 2026-04-18 (stable domain, internal codebase)
