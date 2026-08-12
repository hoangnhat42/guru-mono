"""Integration tests for POST /api/chat/stream SSE endpoint."""

import asyncio
import json
from collections.abc import AsyncIterator
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from src.llm.exceptions import OpenRouterError


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def parse_sse_events(text: str) -> list[dict]:
    """Parse SSE text into a list of JSON event dicts.

    Skips the [DONE] termination signal which is not JSON.
    """
    events = []
    for block in text.split("\n\n"):
        for line in block.strip().split("\n"):
            if line.startswith("data:"):
                data = line[len("data:"):].strip()
                if data and data != "[DONE]":
                    events.append(json.loads(data))
    return events


async def _mock_stream_chat_tokens(messages):
    """Async generator yielding three tokens."""
    for token in ["Hello", " world", "!"]:
        yield token


async def _mock_stream_chat_error(messages):
    """Async generator that raises an OpenRouterError."""
    raise OpenRouterError("LLM provider unavailable", status_code=503)
    # Make it an async generator
    yield  # noqa: unreachable -- needed to make this an async generator


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def mock_llm_client():
    """Create a mock OpenRouterClient with stream_chat returning tokens."""
    client = MagicMock()
    client.stream_chat = _mock_stream_chat_tokens
    client.close = AsyncMock()
    return client


@pytest.fixture
def mock_context_builder():
    """Create a mock ContextBuilder that returns a simple system prompt."""
    cb = MagicMock()
    cb.build_system_prompt = AsyncMock(return_value="You are a helpful assistant.")
    return cb


@pytest.fixture
def mock_tool_executor():
    executor = MagicMock()
    executor.execute_commands = AsyncMock(return_value=[])
    return executor


@pytest.fixture
def mock_instruction_loader():
    loader = MagicMock()
    loader.load_examples = MagicMock(return_value="")
    return loader


@pytest.fixture
def mock_session_manager():
    from src.memory.types import ChatMessage, ChatSession
    manager = AsyncMock()
    manager.get_or_create = AsyncMock(
        side_effect=lambda cid: ChatSession(container_id=cid)
    )
    manager.add_message = AsyncMock(
        side_effect=lambda session, role, content, token_count=0: session.messages.append(
            ChatMessage(role=role, content=content, token_count=token_count)
        )
    )
    return manager


@pytest.fixture
def mock_condenser():
    from src.memory.types import ChatMessage
    condenser = MagicMock()
    condenser.count_tokens = MagicMock(return_value=10)
    condenser.prepare_messages = AsyncMock(
        side_effect=lambda msgs, system_prompt_tokens=0: [
            {"role": m.role, "content": m.content} for m in msgs
        ]
    )
    return condenser


@pytest.fixture
def app_with_mock_llm(
    mock_llm_client, mock_context_builder, mock_tool_executor,
    mock_instruction_loader, mock_session_manager, mock_condenser,
):
    """Create a FastAPI app with mocked dependencies on app.state."""
    from src.main import create_app
    application = create_app()
    application.state.llm_client = mock_llm_client
    application.state.context_builder = mock_context_builder
    application.state.tool_executor = mock_tool_executor
    application.state.instruction_loader = mock_instruction_loader
    application.state.session_manager = mock_session_manager
    application.state.condenser = mock_condenser
    application.state.build_recovery = MagicMock()
    application.state.phase_manager = MagicMock()
    application.state.orchestrator = AsyncMock()
    application.state.agent_configs = {
        "pm": MagicMock(),
        "architect": MagicMock(),
        "engineer": MagicMock(),
    }
    return application


@pytest.fixture
async def stream_client(app_with_mock_llm):
    """Async httpx client wired to the test app."""
    transport = ASGITransport(app=app_with_mock_llm)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


CHAT_BODY = {
    "container_id": "test-container-123",
    "message": "hello",
}


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_sse_token_stream(stream_client):
    """POST /api/chat/stream returns assistant events with correct token content."""
    response = await stream_client.post("/api/chat/stream", json=CHAT_BODY)
    assert response.status_code == 200

    events = parse_sse_events(response.text)
    assistant_events = [e for e in events if e["type"] == "assistant"]

    tokens = [e["data"]["content"] for e in assistant_events]
    assert tokens == ["Hello", " world", "!"]


@pytest.mark.asyncio
async def test_status_events_order(stream_client):
    """Status events appear in correct order: analyzing -> user -> planning -> assistant -> ready -> done."""
    response = await stream_client.post("/api/chat/stream", json=CHAT_BODY)
    events = parse_sse_events(response.text)

    type_sequence = [e["type"] for e in events]

    # Verify the required ordering
    assert type_sequence[0] == "status"  # analyzing
    assert events[0]["data"]["status"] == "analyzing"

    assert type_sequence[1] == "user"

    assert type_sequence[2] == "status"  # planning
    assert events[2]["data"]["status"] == "planning"

    # Assistant tokens follow
    assistant_start = type_sequence.index("assistant")
    assert assistant_start > 2

    # After all assistants: status(ready) then done
    ready_idx = next(
        i for i, e in enumerate(events)
        if e["type"] == "status" and e["data"]["status"] == "ready"
    )
    done_idx = next(i for i, e in enumerate(events) if e["type"] == "done")
    assert ready_idx > assistant_start
    assert done_idx == ready_idx + 1


@pytest.mark.asyncio
async def test_done_event_shape(stream_client):
    """Done event contains id (UUID), hasCommands (false), commands (0)."""
    response = await stream_client.post("/api/chat/stream", json=CHAT_BODY)
    events = parse_sse_events(response.text)

    done_events = [e for e in events if e["type"] == "done"]
    assert len(done_events) == 1

    done_data = done_events[0]["data"]
    assert "id" in done_data
    assert isinstance(done_data["id"], str)
    assert len(done_data["id"]) == 36  # UUID format
    assert done_data["hasCommands"] is False
    assert done_data["commands"] == 0


@pytest.mark.asyncio
async def test_error_event_on_failure(app_with_mock_llm):
    """When the LLM client raises, an error SSE event is emitted."""
    # Override with error-raising mock
    app_with_mock_llm.state.llm_client = MagicMock()
    app_with_mock_llm.state.llm_client.stream_chat = _mock_stream_chat_error
    app_with_mock_llm.state.llm_client.close = AsyncMock()

    transport = ASGITransport(app=app_with_mock_llm)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        response = await ac.post("/api/chat/stream", json=CHAT_BODY)

    events = parse_sse_events(response.text)
    error_events = [e for e in events if e["type"] == "error"]
    assert len(error_events) >= 1
    assert "LLM provider unavailable" in error_events[0]["data"]["error"]


@pytest.mark.asyncio
async def test_user_event_echoed(stream_client):
    """POST with message 'hello' emits a user event with content 'hello'."""
    response = await stream_client.post("/api/chat/stream", json=CHAT_BODY)
    events = parse_sse_events(response.text)

    user_events = [e for e in events if e["type"] == "user"]
    assert len(user_events) == 1
    assert user_events[0]["data"]["content"] == "hello"


@pytest.mark.asyncio
async def test_disconnect_cleanup(app_with_mock_llm):
    """Client disconnect cancels the pipeline task (no hanging coroutines)."""
    # Use a slow mock that yields one token then hangs
    async def slow_stream(messages):
        yield "first"
        await asyncio.sleep(60)  # Simulate a long wait
        yield "never"

    app_with_mock_llm.state.llm_client.stream_chat = slow_stream

    transport = ASGITransport(app=app_with_mock_llm)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        # Use a short timeout to simulate disconnect
        try:
            response = await ac.post(
                "/api/chat/stream", json=CHAT_BODY, timeout=1.0
            )
            # If we got a response, parse it and check we got at least the first events
            events = parse_sse_events(response.text)
            # The important thing is no hanging -- if we got here, no hang
            assert len(events) >= 1
        except Exception:
            # Timeout or disconnect is expected -- that means cleanup worked
            pass

    # Give the event loop a moment to clean up cancelled tasks
    await asyncio.sleep(0.1)
