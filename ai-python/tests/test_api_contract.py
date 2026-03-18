"""HTTP API contract integration tests -- validates backend-go can call ai-python."""
import json

import pytest
from httpx import ASGITransport, AsyncClient
from unittest.mock import AsyncMock, MagicMock

from src.main import create_app


# -- Helpers --

async def _async_iter(items):
    for item in items:
        yield item


def _parse_sse_events(body: str) -> list[dict]:
    """Parse SSE body into list of event dicts, skipping [DONE] and comments."""
    events = []
    for line in body.strip().split("\n"):
        line = line.strip()
        if line.startswith("data:"):
            data_str = line[len("data:"):].strip()
            if data_str == "[DONE]":
                continue
            try:
                events.append(json.loads(data_str))
            except json.JSONDecodeError:
                continue
    return events


# -- Fixtures --

@pytest.fixture
def mock_llm():
    """Mock LLM client with stream_chat returning simple tokens."""
    client = MagicMock()
    client.close = AsyncMock()
    return client


@pytest.fixture
def mock_context_builder():
    """Mock ContextBuilder that returns a simple system prompt."""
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
    condenser = MagicMock()
    condenser.count_tokens = MagicMock(return_value=10)
    condenser.prepare_messages = AsyncMock(
        side_effect=lambda msgs, system_prompt_tokens=0: [
            {"role": m.role, "content": m.content} for m in msgs
        ]
    )
    return condenser


@pytest.fixture
def contract_app(
    mock_llm, mock_context_builder, mock_tool_executor,
    mock_instruction_loader, mock_session_manager, mock_condenser,
):
    """App with mocked dependencies for contract testing."""
    application = create_app()
    application.state.llm_client = mock_llm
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
async def contract_client(contract_app):
    transport = ASGITransport(app=contract_app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


# -- Tests --

class TestChatStreamRequest:
    """STRM-03: Backend-go can POST to /api/chat/stream."""

    @pytest.mark.asyncio
    async def test_chat_stream_accepts_valid_request(self, contract_app, mock_llm):
        """Verify endpoint accepts the request format backend-go will send."""
        mock_llm.stream_chat = lambda messages: _async_iter(["Hello", " world"])

        transport = ASGITransport(app=contract_app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            response = await ac.post(
                "/api/chat/stream",
                json={
                    "container_id": "test-container-123",
                    "message": "Hello",
                    "attachments": [],
                },
            )
            assert response.status_code == 200
            assert "text/event-stream" in response.headers.get("content-type", "")

    @pytest.mark.asyncio
    async def test_chat_stream_rejects_missing_fields(self, contract_client):
        """Verify 422 on missing required fields."""
        response = await contract_client.post("/api/chat/stream", json={})
        assert response.status_code == 422

    @pytest.mark.asyncio
    async def test_chat_stream_accepts_attachments(self, contract_app, mock_llm):
        """Verify attachments with mimeType (camelCase) are accepted."""
        mock_llm.stream_chat = lambda messages: _async_iter(["ok"])

        transport = ASGITransport(app=contract_app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            response = await ac.post(
                "/api/chat/stream",
                json={
                    "container_id": "c1",
                    "message": "See image",
                    "attachments": [{
                        "type": "image",
                        "data": "base64data",
                        "name": "test.png",
                        "mimeType": "image/png",
                        "size": 100,
                    }],
                },
            )
            assert response.status_code == 200


class TestEventSequence:
    """STRM-05: Event sequence matches Go flow."""

    @pytest.mark.asyncio
    async def test_stream_contains_done_signal(self, contract_app, mock_llm):
        """Verify SSE stream ends with [DONE]."""
        mock_llm.stream_chat = lambda messages: _async_iter(["Hi"])

        transport = ASGITransport(app=contract_app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            response = await ac.post(
                "/api/chat/stream",
                json={"container_id": "c1", "message": "test", "attachments": []},
            )
            body = response.text
            # The last data line should be [DONE]
            data_lines = [line for line in body.strip().split("\n") if line.strip().startswith("data:")]
            last_data = data_lines[-1] if data_lines else ""
            assert "[DONE]" in last_data, f"Last data line should be [DONE], got: {last_data}"

    @pytest.mark.asyncio
    async def test_stream_event_types_in_order(self, contract_app, mock_llm):
        """Verify event order: status(analyzing) -> user -> status(planning) -> assistant -> status(ready) -> done."""
        mock_llm.stream_chat = lambda messages: _async_iter(["token1"])

        transport = ASGITransport(app=contract_app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            response = await ac.post(
                "/api/chat/stream",
                json={"container_id": "c1", "message": "test", "attachments": []},
            )
            body = response.text
            events = _parse_sse_events(body)
            types = [e["type"] for e in events]
            assert types == ["status", "user", "status", "assistant", "status", "done"], f"Got: {types}"

    @pytest.mark.asyncio
    async def test_stream_events_have_correct_structure(self, contract_app, mock_llm):
        """Verify each event has type and data fields matching Go format."""
        mock_llm.stream_chat = lambda messages: _async_iter(["Hello"])

        transport = ASGITransport(app=contract_app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            response = await ac.post(
                "/api/chat/stream",
                json={"container_id": "c1", "message": "test", "attachments": []},
            )
            events = _parse_sse_events(response.text)
            for event in events:
                assert "type" in event, f"Event missing 'type': {event}"
                assert "data" in event, f"Event missing 'data': {event}"

            # Check done event has camelCase fields
            done_event = [e for e in events if e["type"] == "done"][0]
            assert "hasCommands" in done_event["data"], f"Done event missing hasCommands: {done_event}"
            assert "commands" in done_event["data"], f"Done event missing commands: {done_event}"


class TestForwardedHeaders:
    """Verify header extraction for backend-go forwarded requests."""

    def test_forwarded_context_extraction(self):
        from src.api.middleware import ForwardedContext, get_forwarded_context
        from unittest.mock import MagicMock

        mock_request = MagicMock()
        mock_request.headers = {"X-Container-ID": "c123", "X-User-ID": "u456"}
        ctx = get_forwarded_context(mock_request)
        assert ctx.container_id == "c123"
        assert ctx.user_id == "u456"

    def test_forwarded_context_missing_headers(self):
        from src.api.middleware import get_forwarded_context
        from unittest.mock import MagicMock

        mock_request = MagicMock()
        mock_request.headers = {}
        ctx = get_forwarded_context(mock_request)
        assert ctx.container_id is None
        assert ctx.user_id is None
