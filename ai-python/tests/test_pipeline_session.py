"""Integration tests for the chat pipeline with session management."""

import asyncio

import pytest
from unittest.mock import AsyncMock, MagicMock, patch

from src.api.models import ChatRequest
from src.events.bus import ConversationEventBus
from src.memory.types import ChatMessage, ChatSession


@pytest.fixture
def chat_request():
    return ChatRequest(container_id="test-container", message="Hello world")


@pytest.fixture
def mock_client():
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


@pytest.fixture
def mock_session_manager():
    manager = AsyncMock()
    session = ChatSession(
        container_id="test-container",
        messages=[
            ChatMessage(role="user", content="previous question"),
            ChatMessage(role="assistant", content="previous answer"),
        ],
    )
    manager.get_or_create = AsyncMock(return_value=session)
    manager.add_message = AsyncMock(side_effect=lambda s, role, content, token_count=0: s.messages.append(
        ChatMessage(role=role, content=content, token_count=token_count)
    ))
    return manager


@pytest.fixture
def mock_condenser():
    condenser = MagicMock()
    condenser.count_tokens = MagicMock(return_value=10)
    condenser.prepare_messages = AsyncMock(side_effect=lambda msgs, system_prompt_tokens=0: [
        {"role": m.role, "content": m.content} for m in msgs
    ])
    return condenser


def make_stream(*tokens):
    """Create an async generator yielding tokens, tracking calls."""
    async def stream(messages):
        stream.last_messages = messages
        stream.call_count = getattr(stream, 'call_count', 0) + 1
        for t in tokens:
            yield t
    stream.last_messages = None
    stream.call_count = 0
    return stream


async def collect_events(bus: ConversationEventBus) -> list[dict]:
    events = []
    async for event in bus.stream():
        events.append(event)
    return events


@pytest.mark.asyncio
async def test_pipeline_uses_session_history(
    chat_request, mock_client, mock_context_builder, mock_tool_executor,
    mock_instruction_loader, mock_session_manager, mock_condenser,
):
    """Pipeline with session_manager uses session history (not single user message)."""
    from src.llm.pipeline import run_chat_pipeline

    mock_client.stream_chat = make_stream("response text")
    bus = ConversationEventBus()
    events_task = asyncio.create_task(collect_events(bus))

    await run_chat_pipeline(
        chat_request, bus, mock_client, mock_context_builder,
        mock_tool_executor, mock_instruction_loader,
        session_manager=mock_session_manager, condenser=mock_condenser, auth_token="",
    )

    await events_task

    # Session manager should have been called
    mock_session_manager.get_or_create.assert_called_once_with("test-container")

    # Condenser.prepare_messages should have been called with session messages
    mock_condenser.prepare_messages.assert_called_once()

    # stream_chat should receive messages with system prompt + history (more than 2 messages)
    messages_passed = mock_client.stream_chat.last_messages
    assert messages_passed[0]["role"] == "system"
    assert len(messages_passed) >= 4  # system + previous user + previous assistant + new user


@pytest.mark.asyncio
async def test_pipeline_persists_user_and_assistant(
    chat_request, mock_client, mock_context_builder, mock_tool_executor,
    mock_instruction_loader, mock_session_manager, mock_condenser,
):
    """Pipeline persists both user and assistant messages via session_manager."""
    from src.llm.pipeline import run_chat_pipeline

    mock_client.stream_chat = make_stream("assistant reply")
    bus = ConversationEventBus()
    events_task = asyncio.create_task(collect_events(bus))

    await run_chat_pipeline(
        chat_request, bus, mock_client, mock_context_builder,
        mock_tool_executor, mock_instruction_loader,
        session_manager=mock_session_manager, condenser=mock_condenser, auth_token="",
    )

    await events_task

    # add_message should be called at least twice: once for user, once for assistant
    calls = mock_session_manager.add_message.call_args_list
    roles = [c[0][1] for c in calls]  # second positional arg is role
    assert "user" in roles
    assert "assistant" in roles


@pytest.mark.asyncio
async def test_pipeline_without_session_manager(
    chat_request, mock_client, mock_context_builder, mock_tool_executor,
    mock_instruction_loader,
):
    """Pipeline with session_manager=None works as before (single user message)."""
    from src.llm.pipeline import run_chat_pipeline

    mock_client.stream_chat = make_stream("Hello ", "there!")
    bus = ConversationEventBus()
    events_task = asyncio.create_task(collect_events(bus))

    await run_chat_pipeline(
        chat_request, bus, mock_client, mock_context_builder,
        mock_tool_executor, mock_instruction_loader,
        session_manager=None, condenser=None, auth_token="",
    )

    events = await events_task

    # stream_chat should receive exactly 2 messages: system + user
    messages_passed = mock_client.stream_chat.last_messages
    assert len(messages_passed) == 2
    assert messages_passed[0]["role"] == "system"
    assert messages_passed[1]["role"] == "user"
    assert messages_passed[1]["content"] == "Hello world"

    # Done event should still be emitted
    done_events = [e for e in events if e["type"] == "done"]
    assert len(done_events) == 1
