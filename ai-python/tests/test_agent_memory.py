"""Tests for AgentMemoryStore and ContextBuilder agent memory integration."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.knowledge.memory import (
    AgentMemoryStore,
    MAX_ENTRIES_PER_CONTAINER,
    MemoryEntry,
    VALID_CATEGORIES,
)
from src.prompts.context_builder import ContextBuilder


# ---------------------------------------------------------------------------
# MemoryEntry dataclass
# ---------------------------------------------------------------------------


def test_memory_entry_dataclass():
    """MemoryEntry fields are accessible and defaults work."""
    entry = MemoryEntry(
        container_id="c-1",
        category="tech_stack",
        key="framework",
        content="Uses React",
    )
    assert entry.container_id == "c-1"
    assert entry.category == "tech_stack"
    assert entry.key == "framework"
    assert entry.content == "Uses React"
    assert isinstance(entry.id, str)
    assert isinstance(entry.created_at, datetime)
    assert isinstance(entry.updated_at, datetime)


# ---------------------------------------------------------------------------
# VALID_CATEGORIES
# ---------------------------------------------------------------------------


def test_valid_categories():
    """VALID_CATEGORIES contains all required category types."""
    assert "tech_stack" in VALID_CATEGORIES
    assert "error_pattern" in VALID_CATEGORIES
    assert "code_pattern" in VALID_CATEGORIES
    assert "convention" in VALID_CATEGORIES
    assert len(VALID_CATEGORIES) == 4


# ---------------------------------------------------------------------------
# AgentMemoryStore.store -- category validation
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_memory_store_store_validates_category():
    """store() with invalid category should NOT call pool.acquire (early return)."""
    pool = MagicMock()
    pool.acquire = MagicMock()
    store = AgentMemoryStore(pool)

    entry = MemoryEntry(
        container_id="c-1",
        category="invalid_cat",
        key="test",
        content="nope",
    )
    await store.store(entry)

    pool.acquire.assert_not_called()


# ---------------------------------------------------------------------------
# AgentMemoryStore.load -- returns entries
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_memory_store_load_returns_entries():
    """load() should return list of MemoryEntry from DB rows."""
    now = datetime.now(timezone.utc)
    test_id = uuid.uuid4()
    fake_rows = [
        {
            "id": test_id,
            "container_id": "container-1",
            "category": "tech_stack",
            "key": "framework",
            "content": "React with TypeScript",
            "created_at": now,
            "updated_at": now,
        }
    ]

    mock_conn = AsyncMock()
    mock_conn.fetch = AsyncMock(return_value=fake_rows)

    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__ = AsyncMock(return_value=mock_conn)
    ctx.__aexit__ = AsyncMock(return_value=False)
    pool.acquire.return_value = ctx

    store = AgentMemoryStore(pool)
    entries = await store.load("container-1")

    assert len(entries) == 1
    assert entries[0].container_id == "container-1"
    assert entries[0].category == "tech_stack"
    assert entries[0].key == "framework"
    assert entries[0].content == "React with TypeScript"


# ---------------------------------------------------------------------------
# AgentMemoryStore.store -- upsert ON CONFLICT
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_memory_store_upsert_on_conflict():
    """store() SQL should contain ON CONFLICT for upsert behavior."""
    mock_conn = AsyncMock()
    mock_conn.execute = AsyncMock(return_value="INSERT 0 1")

    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__ = AsyncMock(return_value=mock_conn)
    ctx.__aexit__ = AsyncMock(return_value=False)
    pool.acquire.return_value = ctx

    store = AgentMemoryStore(pool)
    entry = MemoryEntry(
        container_id="c-1",
        category="tech_stack",
        key="framework",
        content="React",
    )
    await store.store(entry)

    # Check that execute was called and at least one call contains ON CONFLICT
    calls = mock_conn.execute.call_args_list
    assert any("ON CONFLICT" in str(call) for call in calls)


# ---------------------------------------------------------------------------
# LRU eviction SQL contains OFFSET
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_max_entries_eviction_sql():
    """store() should execute DELETE with OFFSET 20 for LRU eviction."""
    mock_conn = AsyncMock()
    mock_conn.execute = AsyncMock(return_value="DELETE 0")

    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__ = AsyncMock(return_value=mock_conn)
    ctx.__aexit__ = AsyncMock(return_value=False)
    pool.acquire.return_value = ctx

    store = AgentMemoryStore(pool)
    entry = MemoryEntry(
        container_id="c-1",
        category="convention",
        key="naming",
        content="camelCase",
    )
    await store.store(entry)

    calls = mock_conn.execute.call_args_list
    # Second execute call should be the eviction DELETE with OFFSET
    assert any("OFFSET" in str(call) for call in calls)
    # Verify the offset value is MAX_ENTRIES_PER_CONTAINER (20)
    assert any(
        MAX_ENTRIES_PER_CONTAINER in call.args or MAX_ENTRIES_PER_CONTAINER in call[0]
        for call in calls
        if call.args
    )


# ---------------------------------------------------------------------------
# ContextBuilder -- agent memory injection
# ---------------------------------------------------------------------------


def _make_mock_backend() -> MagicMock:
    """Create a mock BackendGoClient."""
    backend = MagicMock()
    backend.get_file_tree = AsyncMock(return_value=[])
    backend.get_file_content = AsyncMock(return_value="")
    backend.get_backend_status = AsyncMock(return_value={})
    backend.get_phases = AsyncMock(return_value=[])
    backend.get_documents = AsyncMock(return_value=[])
    return backend


def _make_mock_loader() -> MagicMock:
    """Create a mock InstructionLoader."""
    loader = MagicMock()
    loader.load_core_instructions.return_value = "CORE"
    loader.analyze_user_request.return_value = ([], [])
    loader.analyze_user_request_with_db = AsyncMock(return_value=([], []))
    loader.load_examples.return_value = ""
    loader.load_context.return_value = ""
    return loader


@pytest.mark.asyncio
async def test_context_builder_agent_memory_injection():
    """ContextBuilder should inject AGENT MEMORY section when memory_store has entries."""
    now = datetime.now(timezone.utc)
    entries = [
        MemoryEntry(
            container_id="c-1",
            category="tech_stack",
            key="framework",
            content="Uses React",
            created_at=now,
            updated_at=now,
        ),
        MemoryEntry(
            container_id="c-1",
            category="convention",
            key="naming",
            content="camelCase",
            created_at=now,
            updated_at=now,
        ),
    ]
    memory_store = MagicMock()
    memory_store.load = AsyncMock(return_value=entries)

    backend = _make_mock_backend()
    loader = _make_mock_loader()

    builder = ContextBuilder(
        backend, loader,
        knowledge_store=None,
        memory_store=memory_store,
    )

    result = await builder.build_system_prompt("c-1", "hello")

    assert "AGENT MEMORY" in result
    assert "Tech Stack" in result
    assert "Uses React" in result
    assert "Convention" in result
    assert "camelCase" in result


@pytest.mark.asyncio
async def test_context_builder_no_memory_store():
    """ContextBuilder without memory_store should not include AGENT MEMORY section."""
    backend = _make_mock_backend()
    loader = _make_mock_loader()

    builder = ContextBuilder(backend, loader, knowledge_store=None, memory_store=None)

    result = await builder.build_system_prompt("c-1", "hello")

    assert "AGENT MEMORY" not in result
    assert "CORE" in result
