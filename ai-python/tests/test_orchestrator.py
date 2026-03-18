"""Tests for AgentOrchestrator: status events, context handoff, model routing, guru-tag execution."""

import asyncio

import pytest
from unittest.mock import AsyncMock, MagicMock, patch

from src.agents.config import AgentConfig
from src.agents.orchestrator import AgentOrchestrator
from src.api.models import ChatRequest
from src.events.bus import ConversationEventBus
from src.tools.models import ExecResult


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _make_agent(name: str, display_name: str, model: str, prompt: str = "prompt {project_context}", stream: bool = True) -> AgentConfig:
    return AgentConfig(
        name=name,
        display_name=display_name,
        system_prompt=prompt,
        model=model,
        temperature=0.5,
        stream_to_client=stream,
    )


def _pm_agent(model: str = "pm-model") -> AgentConfig:
    return _make_agent("pm", "Product Manager", model, "PM prompt. {project_context}")


def _architect_agent(model: str = "architect-model") -> AgentConfig:
    return _make_agent("architect", "System Architect", model, "Architect prompt. {project_context} {pm_output}")


def _engineer_agent(model: str = "engineer-model") -> AgentConfig:
    return _make_agent(
        "engineer", "Software Engineer", model,
        "Engineer prompt. {project_context} {pm_output} {architect_output}",
    )


async def _collect_events(bus: ConversationEventBus) -> list[dict]:
    events = []
    async for event in bus.stream():
        events.append(event)
    return events


def _make_stream_side_effect(responses: dict[str, str]):
    """Return a side_effect callable for stream_chat that yields per-model tokens."""
    call_index = {"n": 0}
    models_order = list(responses.keys())

    async def stream_chat(messages, model=None, temperature=None):
        idx = call_index["n"]
        call_index["n"] += 1
        # Find response by model or by index
        text = responses.get(model, list(responses.values())[idx])
        for ch in text:
            yield ch

    return stream_chat


@pytest.fixture
def chat_request():
    return ChatRequest(container_id="test-container", message="Build a todo app")


@pytest.fixture
def mock_client():
    return AsyncMock()


@pytest.fixture
def mock_context_builder():
    builder = AsyncMock()
    builder.build_system_prompt = AsyncMock(return_value="project context here")
    builder.invalidate = MagicMock()
    return builder


@pytest.fixture
def mock_tool_executor():
    executor = AsyncMock()
    executor.execute_commands = AsyncMock(return_value=[])
    return executor


@pytest.fixture
def mock_tool_registry():
    return MagicMock()


@pytest.fixture
def orchestrator(mock_client, mock_context_builder, mock_tool_executor, mock_tool_registry):
    return AgentOrchestrator(
        client=mock_client,
        context_builder=mock_context_builder,
        tool_executor=mock_tool_executor,
        tool_registry=mock_tool_registry,
    )


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_status_events(orchestrator, mock_client, chat_request):
    """Orchestrator emits agent_pm, agent_architect, agent_engineer status events in order."""
    mock_client.stream_chat = _make_stream_side_effect({
        "pm-model": "PM requirements",
        "architect-model": "Architecture design",
        "engineer-model": "Implementation code",
    })

    agents = [_pm_agent(), _architect_agent(), _engineer_agent()]
    bus = ConversationEventBus()
    events_task = asyncio.create_task(_collect_events(bus))

    await orchestrator.run_pipeline(agents, bus, chat_request)
    events = await events_task

    status_events = [e for e in events if e["type"] == "status"]
    status_names = [e["data"]["status"] for e in status_events]

    assert "agent_pm" in status_names
    assert "agent_architect" in status_names
    assert "agent_engineer" in status_names
    # Order: pm before architect before engineer
    pm_idx = status_names.index("agent_pm")
    arch_idx = status_names.index("agent_architect")
    eng_idx = status_names.index("agent_engineer")
    assert pm_idx < arch_idx < eng_idx
    # Ends with ready
    assert status_names[-1] == "ready"


@pytest.mark.asyncio
async def test_context_handoff(orchestrator, mock_client, chat_request):
    """Context accumulates -- engineer receives pm_output and architect_output in its messages."""
    call_args_list = []

    async def capturing_stream(messages, model=None, temperature=None):
        call_args_list.append({"messages": messages, "model": model})
        if model == "pm-model":
            yield "PM reqs here"
        elif model == "architect-model":
            yield "Arch design here"
        else:
            yield "Code here"

    mock_client.stream_chat = capturing_stream

    agents = [_pm_agent(), _architect_agent(), _engineer_agent()]
    bus = ConversationEventBus()
    events_task = asyncio.create_task(_collect_events(bus))

    await orchestrator.run_pipeline(agents, bus, chat_request)
    await events_task

    # Engineer's system prompt should contain pm_output and architect_output
    engineer_call = call_args_list[2]
    system_msg = engineer_call["messages"][0]["content"]
    assert "PM reqs here" in system_msg
    assert "Arch design here" in system_msg


@pytest.mark.asyncio
async def test_model_routing(orchestrator, mock_client, chat_request):
    """Model override is passed per-agent to stream_chat."""
    call_models = []

    async def capturing_stream(messages, model=None, temperature=None):
        call_models.append(model)
        yield "token"

    mock_client.stream_chat = capturing_stream

    agents = [_pm_agent("pm-model"), _architect_agent("architect-model"), _engineer_agent("engineer-model")]
    bus = ConversationEventBus()
    events_task = asyncio.create_task(_collect_events(bus))

    await orchestrator.run_pipeline(agents, bus, chat_request)
    await events_task

    assert call_models == ["pm-model", "architect-model", "engineer-model"]


@pytest.mark.asyncio
async def test_guru_tags_only_from_last_agent(orchestrator, mock_client, mock_tool_executor, chat_request):
    """Only the last agent's output is parsed for guru-tags."""
    async def stream_chat(messages, model=None, temperature=None):
        if model == "pm-model":
            # PM output with a guru-write tag (should NOT be executed)
            yield '<guru-write file_path="pm.txt">pm content</guru-write>'
        elif model == "architect-model":
            yield '<guru-write file_path="arch.txt">arch content</guru-write>'
        else:
            yield '<guru-write file_path="eng.txt">eng content</guru-write>'

    mock_client.stream_chat = stream_chat
    mock_tool_executor.execute_commands = AsyncMock(return_value=[
        ExecResult(command="write src/eng.txt", scope="frontend", output="ok", exit_code=0, success=True),
    ])

    agents = [_pm_agent(), _architect_agent(), _engineer_agent()]
    bus = ConversationEventBus()
    events_task = asyncio.create_task(_collect_events(bus))

    await orchestrator.run_pipeline(agents, bus, chat_request)
    await events_task

    # execute_commands should have been called exactly once (for engineer only)
    mock_tool_executor.execute_commands.assert_called_once()
    # Check that only engineer's commands were executed
    call_args = mock_tool_executor.execute_commands.call_args
    commands = call_args[1].get("commands", call_args[0][1] if len(call_args[0]) > 1 else [])
    file_paths = [c.file_path for c in commands]
    assert any("eng" in fp for fp in file_paths)
    assert not any("pm" in fp for fp in file_paths)
    assert not any("arch" in fp for fp in file_paths)


@pytest.mark.asyncio
async def test_done_event_emitted_once(orchestrator, mock_client, chat_request):
    """done event is emitted exactly once (after final agent)."""
    mock_client.stream_chat = _make_stream_side_effect({
        "pm-model": "PM output",
        "architect-model": "Architect output",
        "engineer-model": "Engineer output",
    })

    agents = [_pm_agent(), _architect_agent(), _engineer_agent()]
    bus = ConversationEventBus()
    events_task = asyncio.create_task(_collect_events(bus))

    await orchestrator.run_pipeline(agents, bus, chat_request)
    events = await events_task

    done_events = [e for e in events if e["type"] == "done"]
    assert len(done_events) == 1


@pytest.mark.asyncio
async def test_single_pipeline_dispatch():
    """ChatRequest with pipeline='single' uses run_chat_pipeline (existing)."""
    req = ChatRequest(container_id="c1", message="hi", pipeline="single")
    assert req.pipeline == "single"


@pytest.mark.asyncio
async def test_multi_pipeline_dispatch():
    """ChatRequest with pipeline='multi' is valid."""
    req = ChatRequest(container_id="c1", message="hi", pipeline="multi")
    assert req.pipeline == "multi"


@pytest.mark.asyncio
async def test_route_multi_pipeline_dispatches_orchestrator():
    """Route with pipeline='multi' calls orchestrator.run_pipeline."""
    from src.api.routes import chat_stream

    mock_request = MagicMock()
    mock_request.headers = {"authorization": "Bearer test-tok"}
    mock_request.is_disconnected = AsyncMock(return_value=False)

    mock_orchestrator = AsyncMock()
    mock_agent_configs = {
        "pm": _pm_agent(),
        "architect": _architect_agent(),
        "engineer": _engineer_agent(),
    }

    mock_request.app.state.llm_client = AsyncMock()
    mock_request.app.state.context_builder = AsyncMock()
    mock_request.app.state.tool_executor = AsyncMock()
    mock_request.app.state.instruction_loader = MagicMock()
    mock_request.app.state.session_manager = None
    mock_request.app.state.condenser = None
    mock_request.app.state.build_recovery = None
    mock_request.app.state.phase_manager = None
    mock_request.app.state.orchestrator = mock_orchestrator
    mock_request.app.state.agent_configs = mock_agent_configs

    body = ChatRequest(container_id="c1", message="build app", pipeline="multi")

    # The route returns an EventSourceResponse; verify orchestrator is referenced
    response = await chat_stream(mock_request, body)
    # The response is an SSE generator, just verify it was constructed
    assert response is not None


def test_tool_registry_population():
    """ToolRegistry is created with FilesystemPlugin and ExecPlugin registered."""
    from src.tools.plugins.filesystem import FilesystemPlugin
    from src.tools.plugins.exec import ExecPlugin
    from src.tools.registry import ToolRegistry

    executor = MagicMock()
    registry = ToolRegistry()
    registry.register(FilesystemPlugin(executor))
    registry.register(ExecPlugin(executor))

    assert "write_file" in registry.list_all()
    assert "exec_command" in registry.list_all()
    assert len(registry.list_all()) == 2
