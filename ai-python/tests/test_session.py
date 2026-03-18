"""Tests for session memory types and MessageStore."""

import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.memory.store import MessageStore
from src.memory.types import ChatMessage, ChatSession


# ---- Type tests ----


def test_chat_message_defaults():
    msg = ChatMessage(role="user", content="hello")
    # id is a valid uuid
    uuid.UUID(msg.id)
    assert msg.role == "user"
    assert msg.content == "hello"
    assert msg.token_count == 0
    assert isinstance(msg.timestamp, datetime)


def test_chat_session_defaults():
    session = ChatSession(container_id="abc-123")
    uuid.UUID(session.id)
    assert session.container_id == "abc-123"
    assert session.messages == []
    assert session.title == ""
    assert session.is_active is True
    assert isinstance(session.created_at, datetime)
    assert isinstance(session.updated_at, datetime)


# ---- Helper to mock asyncpg pool ----


def _make_mock_pool():
    """Create a mock asyncpg pool with acquire() as async context manager."""
    pool = MagicMock()
    conn = AsyncMock()

    @asynccontextmanager
    async def acquire():
        yield conn

    pool.acquire = acquire
    return pool, conn


# ---- MessageStore tests ----


@pytest.mark.asyncio
async def test_message_store_load_session_none():
    pool, conn = _make_mock_pool()
    conn.fetchrow.return_value = None

    store = MessageStore(pool)
    result = await store.load_session("container-xyz")

    assert result is None
    conn.fetchrow.assert_called_once()


@pytest.mark.asyncio
async def test_message_store_load_session_with_messages():
    pool, conn = _make_mock_pool()
    now = datetime.now(timezone.utc)
    session_uuid = uuid.uuid4()
    msg_uuid = uuid.uuid4()

    conn.fetchrow.return_value = {
        "id": session_uuid,
        "container_id": "ctr-1",
        "title": "My Session",
        "is_active": True,
        "created_at": now,
        "updated_at": now,
    }
    conn.fetch.return_value = [
        {
            "id": msg_uuid,
            "role": "user",
            "content": "hi",
            "token_count": 5,
            "created_at": now,
        }
    ]

    store = MessageStore(pool)
    session = await store.load_session("ctr-1")

    assert session is not None
    assert session.id == str(session_uuid)
    assert session.container_id == "ctr-1"
    assert session.title == "My Session"
    assert len(session.messages) == 1
    assert session.messages[0].role == "user"
    assert session.messages[0].content == "hi"
    assert session.messages[0].token_count == 5


@pytest.mark.asyncio
async def test_message_store_persist_message():
    pool, conn = _make_mock_pool()

    store = MessageStore(pool)
    await store.persist_message("00000000-0000-0000-0000-000000000001", "user", "hello", 3)

    assert conn.execute.call_count == 2


@pytest.mark.asyncio
async def test_persist_message_error_handling():
    pool, conn = _make_mock_pool()
    conn.execute.side_effect = RuntimeError("DB down")

    store = MessageStore(pool)
    # Should not raise -- fire-and-forget safety
    await store.persist_message("00000000-0000-0000-0000-000000000001", "user", "hello")
