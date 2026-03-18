"""Integration tests for the chat pipeline with guru-tag parsing and tool execution."""

import pytest
from unittest.mock import AsyncMock, MagicMock, patch

from src.api.models import ChatRequest
from src.events.bus import ConversationEventBus
from src.tools.models import ExecResult


@pytest.fixture
def chat_request():
    return ChatRequest(container_id="test-container", message="Hello world")


@pytest.fixture
def mock_client():
    """Mock OpenRouterClient."""
    client = AsyncMock()
    return client


@pytest.fixture
def mock_context_builder():
    builder = AsyncMock()
    builder.build_system_prompt = AsyncMock(return_value="system prompt")
    builder.invalidate = MagicMock()
    return builder


@pytest.fixture
def mock_tool_executor():
    executor = AsyncMock()
    executor.execute_commands = AsyncMock(return_value=[])
    return executor


@pytest.fixture
def mock_instruction_loader():
    loader = MagicMock()
    loader.load_examples = MagicMock(return_value="")
    return loader


def make_stream(*tokens):
    """Create an async generator yielding tokens."""
    async def stream(messages):
        for t in tokens:
            yield t
    return stream


async def collect_events(bus: ConversationEventBus) -> list[dict]:
    events = []
    async for event in bus.stream():
        events.append(event)
    return events


@pytest.mark.asyncio
async def test_pipeline_no_tags(
    chat_request, mock_client, mock_context_builder, mock_tool_executor, mock_instruction_loader
):
    """LLM returns plain text -> no command execution, done event has has_commands=False."""
    from src.llm.pipeline import run_chat_pipeline

    mock_client.stream_chat = make_stream("Hello ", "there!")
    bus = ConversationEventBus()

    import asyncio
    events_task = asyncio.create_task(collect_events(bus))

    await run_chat_pipeline(
        chat_request, bus, mock_client, mock_context_builder,
        mock_tool_executor, mock_instruction_loader, auth_token=""
    )

    events = await events_task

    # Should NOT call execute_commands
    mock_tool_executor.execute_commands.assert_not_called()

    # Done event should have has_commands=False
    done_events = [e for e in events if e["type"] == "done"]
    assert len(done_events) == 1
    assert done_events[0]["data"]["hasCommands"] is False


@pytest.mark.asyncio
async def test_pipeline_with_write_tag(
    chat_request, mock_client, mock_context_builder, mock_tool_executor, mock_instruction_loader
):
    """LLM returns guru-write tag -> parse, execute, emit exec_output, done has has_commands=True."""
    from src.llm.pipeline import run_chat_pipeline

    response_text = 'Here is the file:\n<guru-write file_path="app.tsx">console.log("hi")</guru-write>'
    mock_client.stream_chat = make_stream(response_text)

    mock_tool_executor.execute_commands = AsyncMock(return_value=[
        ExecResult(command="write src/app.tsx", scope="frontend", output="ok", exit_code=0, success=True)
    ])

    bus = ConversationEventBus()

    import asyncio
    events_task = asyncio.create_task(collect_events(bus))

    await run_chat_pipeline(
        chat_request, bus, mock_client, mock_context_builder,
        mock_tool_executor, mock_instruction_loader, auth_token=""
    )

    events = await events_task

    # Should call execute_commands
    mock_tool_executor.execute_commands.assert_called_once()

    # Should have exec_output event
    exec_events = [e for e in events if e["type"] == "exec_output"]
    assert len(exec_events) == 1
    assert exec_events[0]["data"]["command"] == "write src/app.tsx"

    # Done event should have has_commands=True
    done_events = [e for e in events if e["type"] == "done"]
    assert len(done_events) == 1
    assert done_events[0]["data"]["hasCommands"] is True
    assert done_events[0]["data"]["commands"] == 1


@pytest.mark.asyncio
async def test_pipeline_context_invalidated(
    chat_request, mock_client, mock_context_builder, mock_tool_executor, mock_instruction_loader
):
    """After commands execute -> context_builder.invalidate(container_id) called."""
    from src.llm.pipeline import run_chat_pipeline

    response_text = '<guru-write file_path="index.tsx">code</guru-write>'
    mock_client.stream_chat = make_stream(response_text)

    mock_tool_executor.execute_commands = AsyncMock(return_value=[
        ExecResult(command="write src/index.tsx", scope="frontend", output="ok", exit_code=0, success=True)
    ])

    bus = ConversationEventBus()

    import asyncio
    events_task = asyncio.create_task(collect_events(bus))

    await run_chat_pipeline(
        chat_request, bus, mock_client, mock_context_builder,
        mock_tool_executor, mock_instruction_loader, auth_token=""
    )

    await events_task

    mock_context_builder.invalidate.assert_called_once_with("test-container")


@pytest.mark.asyncio
async def test_tool_call_followup(
    chat_request, mock_client, mock_context_builder, mock_tool_executor, mock_instruction_loader
):
    """LLM returns load_examples tag -> load examples, second LLM call, combined response parsed."""
    from src.llm.pipeline import run_chat_pipeline

    # First LLM call returns load_examples tag
    first_response = '<load_examples>component_creation_examples.md</load_examples>'
    # Second LLM call returns actual code with guru-write
    second_response = '<guru-write file_path="Button.tsx">export const Button = () => {}</guru-write>'

    call_count = 0

    async def multi_stream(messages):
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            yield first_response
        else:
            yield second_response

    mock_client.stream_chat = multi_stream

    mock_instruction_loader.load_examples = MagicMock(return_value="example content here")

    mock_tool_executor.execute_commands = AsyncMock(return_value=[
        ExecResult(command="write src/Button.tsx", scope="frontend", output="ok", exit_code=0, success=True)
    ])

    bus = ConversationEventBus()

    import asyncio
    events_task = asyncio.create_task(collect_events(bus))

    await run_chat_pipeline(
        chat_request, bus, mock_client, mock_context_builder,
        mock_tool_executor, mock_instruction_loader, auth_token=""
    )

    events = await events_task

    # load_examples should have been called
    mock_instruction_loader.load_examples.assert_called_once_with(["component_creation_examples.md"])

    # Second LLM call should have been made (2 total stream_chat calls via the generator)
    assert call_count == 2

    # Commands should have been executed from the second response
    mock_tool_executor.execute_commands.assert_called_once()


@pytest.mark.asyncio
async def test_pipeline_order_of_operations(
    chat_request, mock_client, mock_context_builder, mock_tool_executor, mock_instruction_loader
):
    """Tool calls processed before guru-tags (load_examples first, then parse combined response)."""
    from src.llm.pipeline import run_chat_pipeline

    # Response with both load_examples and guru-write
    first_response = '<load_examples>react_vite_examples.md</load_examples>\n<guru-write file_path="A.tsx">first</guru-write>'
    second_response = '<guru-write file_path="B.tsx">second</guru-write>'

    call_count = 0

    async def multi_stream(messages):
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            yield first_response
        else:
            yield second_response

    mock_client.stream_chat = multi_stream

    mock_instruction_loader.load_examples = MagicMock(return_value="example content")

    mock_tool_executor.execute_commands = AsyncMock(return_value=[
        ExecResult(command="write src/A.tsx", scope="frontend", output="ok", exit_code=0, success=True),
        ExecResult(command="write src/B.tsx", scope="frontend", output="ok", exit_code=0, success=True),
    ])

    bus = ConversationEventBus()

    import asyncio
    events_task = asyncio.create_task(collect_events(bus))

    await run_chat_pipeline(
        chat_request, bus, mock_client, mock_context_builder,
        mock_tool_executor, mock_instruction_loader, auth_token=""
    )

    events = await events_task

    # Both commands from combined response should be executed
    args = mock_tool_executor.execute_commands.call_args
    commands = args[1].get("commands", args[0][1] if len(args[0]) > 1 else [])
    # Should have 2 write commands (A.tsx from first + B.tsx from second)
    assert len(commands) == 2


@pytest.mark.asyncio
async def test_pipeline_status_events(
    chat_request, mock_client, mock_context_builder, mock_tool_executor, mock_instruction_loader
):
    """When commands present, status events emitted (building status before execution)."""
    from src.llm.pipeline import run_chat_pipeline

    response_text = '<guru-write file_path="main.tsx">code</guru-write>'
    mock_client.stream_chat = make_stream(response_text)

    mock_tool_executor.execute_commands = AsyncMock(return_value=[
        ExecResult(command="write src/main.tsx", scope="frontend", output="ok", exit_code=0, success=True)
    ])

    bus = ConversationEventBus()

    import asyncio
    events_task = asyncio.create_task(collect_events(bus))

    await run_chat_pipeline(
        chat_request, bus, mock_client, mock_context_builder,
        mock_tool_executor, mock_instruction_loader, auth_token=""
    )

    events = await events_task

    status_events = [e for e in events if e["type"] == "status"]
    status_messages = [e["data"]["status"] for e in status_events]

    # Should contain "building" status before exec
    assert "building" in status_messages
    # Should end with "ready"
    assert status_messages[-1] == "ready"


@pytest.mark.asyncio
async def test_pipeline_with_phase_plan(
    chat_request, mock_client, mock_context_builder, mock_tool_executor, mock_instruction_loader
):
    """Pipeline with phase_plan triggers phase_manager.create_phases."""
    from src.llm.pipeline import run_chat_pipeline
    from src.tools.models import PhasePlanEntry, ProcessedResponse

    mock_client.stream_chat = make_stream("Here is the plan")

    mock_phase_manager = AsyncMock()
    plan_entries = [PhasePlanEntry(key="setup", label="Setup", auto_advance=True)]

    fake_processed = ProcessedResponse(
        cleaned_content="Here is the plan",
        has_phase_plan=True,
        phase_plan=plan_entries,
    )

    bus = ConversationEventBus()

    import asyncio
    events_task = asyncio.create_task(collect_events(bus))

    with patch("src.llm.pipeline.parse_guru_tags", return_value=fake_processed):
        await run_chat_pipeline(
            chat_request, bus, mock_client, mock_context_builder,
            mock_tool_executor, mock_instruction_loader,
            phase_manager=mock_phase_manager, auth_token="tok",
        )

    await events_task

    mock_phase_manager.create_phases.assert_called_once_with(
        bus, "test-container", plan_entries, "tok",
    )


@pytest.mark.asyncio
async def test_pipeline_with_backend_writes_triggers_recovery(
    chat_request, mock_client, mock_context_builder, mock_tool_executor, mock_instruction_loader
):
    """Pipeline triggers build_recovery.attempt_recovery when backend/ writes exist."""
    from src.llm.pipeline import run_chat_pipeline
    from src.tools.models import GuruCommand, ProcessedResponse

    response_text = '<guru-write file_path="backend/main.go">package main</guru-write>'
    mock_client.stream_chat = make_stream(response_text)

    mock_build_recovery = AsyncMock()

    fake_processed = ProcessedResponse(
        cleaned_content="",
        commands=[GuruCommand(type="write", file_path="backend/main.go", content="package main")],
        has_commands=True,
    )

    mock_tool_executor.execute_commands = AsyncMock(return_value=[
        ExecResult(command="write backend/main.go", scope="backend", output="ok", exit_code=0, success=True)
    ])

    bus = ConversationEventBus()

    import asyncio
    events_task = asyncio.create_task(collect_events(bus))

    with patch("src.llm.pipeline.parse_guru_tags", return_value=fake_processed):
        await run_chat_pipeline(
            chat_request, bus, mock_client, mock_context_builder,
            mock_tool_executor, mock_instruction_loader,
            build_recovery=mock_build_recovery, auth_token="tok",
        )

    await events_task

    mock_build_recovery.attempt_recovery.assert_called_once()


@pytest.mark.asyncio
async def test_pipeline_no_backend_writes_skips_recovery(
    chat_request, mock_client, mock_context_builder, mock_tool_executor, mock_instruction_loader
):
    """Pipeline does NOT trigger build_recovery when only frontend/ writes exist."""
    from src.llm.pipeline import run_chat_pipeline
    from src.tools.models import GuruCommand, ProcessedResponse

    response_text = '<guru-write file_path="frontend/app.tsx">code</guru-write>'
    mock_client.stream_chat = make_stream(response_text)

    mock_build_recovery = AsyncMock()

    fake_processed = ProcessedResponse(
        cleaned_content="",
        commands=[GuruCommand(type="write", file_path="frontend/app.tsx", content="code")],
        has_commands=True,
    )

    mock_tool_executor.execute_commands = AsyncMock(return_value=[
        ExecResult(command="write frontend/app.tsx", scope="frontend", output="ok", exit_code=0, success=True)
    ])

    bus = ConversationEventBus()

    import asyncio
    events_task = asyncio.create_task(collect_events(bus))

    with patch("src.llm.pipeline.parse_guru_tags", return_value=fake_processed):
        await run_chat_pipeline(
            chat_request, bus, mock_client, mock_context_builder,
            mock_tool_executor, mock_instruction_loader,
            build_recovery=mock_build_recovery, auth_token="tok",
        )

    await events_task

    mock_build_recovery.attempt_recovery.assert_not_called()
