"""Tests for SessionManager: LRU cache, DB fallback, fire-and-forget persistence."""

from __future__ import annotations

import asyncio
import time
from unittest.mock import AsyncMock, patch

import pytest

from src.memory.session import SessionManager
from src.memory.types import ChatMessage, ChatSession


def _make_mock_store() -> AsyncMock:
    """Create a mock MessageStore."""
    store = AsyncMock()
    store.load_session = AsyncMock(return_value=None)
    store.persist_message = AsyncMock()
    return store


# ---- Cache behavior tests ----


@pytest.mark.asyncio
async def test_get_or_create_cache_hit():
    """Second call returns cached session; store.load_session not called twice."""
    store = _make_mock_store()
    mgr = SessionManager(store, max_sessions=15)

    session1 = await mgr.get_or_create("ctr-1")
    session2 = await mgr.get_or_create("ctr-1")

    assert session1 is session2
    # load_session called only once (first cache miss)
    assert store.load_session.call_count == 1


@pytest.mark.asyncio
async def test_get_or_create_cache_miss_db_hit():
    """Store returns a session from DB; verify it gets cached."""
    db_session = ChatSession(container_id="ctr-db", title="From DB")
    store = _make_mock_store()
    store.load_session.return_value = db_session

    mgr = SessionManager(store, max_sessions=15)
    session = await mgr.get_or_create("ctr-db")

    assert session is db_session
    assert session.title == "From DB"
    # Second call should be a cache hit
    session2 = await mgr.get_or_create("ctr-db")
    assert session2 is db_session
    assert store.load_session.call_count == 1


@pytest.mark.asyncio
async def test_get_or_create_cache_miss_db_miss():
    """Store returns None; new ChatSession created with container_id."""
    store = _make_mock_store()
    store.load_session.return_value = None

    mgr = SessionManager(store, max_sessions=15)
    session = await mgr.get_or_create("ctr-new")

    assert session.container_id == "ctr-new"
    assert session.messages == []
    assert session.is_active is True


# ---- LRU eviction tests ----


@pytest.mark.asyncio
async def test_lru_eviction_at_max():
    """Add 16 sessions with max_sessions=15; verify first session evicted."""
    store = _make_mock_store()
    mgr = SessionManager(store, max_sessions=15)

    # Add 15 sessions with distinct timestamps
    for i in range(15):
        with patch("time.time", return_value=float(i)):
            await mgr.get_or_create(f"ctr-{i}")

    assert len(mgr._cache) == 15

    # Add 16th -- should evict ctr-0 (oldest timestamp = 0.0)
    with patch("time.time", return_value=100.0):
        await mgr.get_or_create("ctr-16")

    assert len(mgr._cache) == 15
    assert "ctr-0" not in mgr._cache
    assert "ctr-16" in mgr._cache


@pytest.mark.asyncio
async def test_lru_eviction_respects_access_order():
    """Accessing an old session refreshes its timestamp; it should NOT be evicted."""
    store = _make_mock_store()
    mgr = SessionManager(store, max_sessions=3)

    with patch("time.time", return_value=1.0):
        await mgr.get_or_create("ctr-a")
    with patch("time.time", return_value=2.0):
        await mgr.get_or_create("ctr-b")
    with patch("time.time", return_value=3.0):
        await mgr.get_or_create("ctr-c")

    # Access ctr-a again (refresh its timestamp)
    with patch("time.time", return_value=10.0):
        await mgr.get_or_create("ctr-a")

    # Add 4th -- should evict ctr-b (timestamp=2.0) not ctr-a (timestamp=10.0)
    with patch("time.time", return_value=11.0):
        await mgr.get_or_create("ctr-d")

    assert "ctr-a" in mgr._cache
    assert "ctr-b" not in mgr._cache
    assert "ctr-c" in mgr._cache
    assert "ctr-d" in mgr._cache


# ---- Message persistence tests ----


@pytest.mark.asyncio
async def test_add_message_appends_and_persists():
    """Add message, verify session.messages grows and persist_message called."""
    store = _make_mock_store()
    mgr = SessionManager(store, max_sessions=15)
    session = await mgr.get_or_create("ctr-1")

    msg = await mgr.add_message(session, "user", "hello", token_count=3)
    # Allow background task to run
    await asyncio.sleep(0)

    assert len(session.messages) == 1
    assert session.messages[0] is msg
    assert msg.role == "user"
    assert msg.content == "hello"
    assert msg.token_count == 3
    store.persist_message.assert_called_once_with(session.id, "user", "hello", 3)


@pytest.mark.asyncio
async def test_add_message_fire_and_forget():
    """Mock persist to raise; verify no exception propagates to caller."""
    store = _make_mock_store()
    store.persist_message.side_effect = RuntimeError("DB down")

    mgr = SessionManager(store, max_sessions=15)
    session = await mgr.get_or_create("ctr-1")

    # Should NOT raise
    msg = await mgr.add_message(session, "user", "hello")
    # Allow the background task to execute and fail silently
    await asyncio.sleep(0.05)

    assert len(session.messages) == 1
    assert msg.content == "hello"


# ---- Shutdown tests ----


@pytest.mark.asyncio
async def test_shutdown_awaits_pending():
    """Add messages, call shutdown, verify all tasks completed."""
    store = _make_mock_store()
    # Make persist_message slow
    async def _slow_persist(*a: object) -> None:
        await asyncio.sleep(0.01)

    store.persist_message = AsyncMock(side_effect=_slow_persist)

    mgr = SessionManager(store, max_sessions=15)
    session = await mgr.get_or_create("ctr-1")

    await mgr.add_message(session, "user", "msg1")
    await mgr.add_message(session, "assistant", "msg2")

    # Tasks may still be pending
    await mgr.shutdown()

    # After shutdown, all tasks should be done
    assert len(mgr._pending_tasks) == 0
