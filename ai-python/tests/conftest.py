import pytest
from httpx import ASGITransport, AsyncClient
from starlette.testclient import TestClient
from unittest.mock import AsyncMock

from src.main import create_app
from src.events.bus import ConversationEventBus


@pytest.fixture
def app():
    return create_app()


@pytest.fixture
async def client(app):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest.fixture
def event_bus():
    return ConversationEventBus()


@pytest.fixture
def sync_client(app):
    """Synchronous test client for WebSocket testing (httpx AsyncClient doesn't support WS)."""
    return TestClient(app)


@pytest.fixture
def mock_settings():
    """Settings override for tests -- no real API key needed."""
    from src.config import Settings
    return Settings(
        openrouter_api_key="test-key-12345",
        openrouter_base_url="https://openrouter.ai/api/v1",
        openrouter_model="test/model",
        ai_temperature=0.7,
        llm_timeout=30,
        llm_connect_timeout=5,
    )
