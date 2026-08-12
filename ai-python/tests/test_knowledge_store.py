"""Tests for KnowledgeStore chunking, ingestion, search, and keyword triggers."""

from __future__ import annotations

import time
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.knowledge.embedding import EmbeddingClient
from src.knowledge.store import KnowledgeStore


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


class _FakeAcquire:
    """Async context manager that mimics asyncpg pool.acquire()."""

    def __init__(self, conn: AsyncMock) -> None:
        self.conn = conn

    async def __aenter__(self) -> AsyncMock:
        return self.conn

    async def __aexit__(self, *args: object) -> None:
        pass


@pytest.fixture
def mock_pool() -> AsyncMock:
    pool = MagicMock()
    conn = AsyncMock()
    pool.acquire.side_effect = lambda: _FakeAcquire(conn)
    # Stash conn on pool for easy test access
    pool._conn = conn
    return pool


@pytest.fixture
def mock_embedding() -> AsyncMock:
    emb = AsyncMock(spec=EmbeddingClient)
    emb.dimensions = 1536
    return emb


@pytest.fixture
def store(mock_pool: AsyncMock, mock_embedding: AsyncMock) -> KnowledgeStore:
    return KnowledgeStore(pool=mock_pool, embedding=mock_embedding)


# ---------------------------------------------------------------------------
# Chunking tests
# ---------------------------------------------------------------------------


def test_chunk_text_short_text(store: KnowledgeStore) -> None:
    """Text shorter than CHUNK_SIZE returns a single chunk."""
    text = "Hello world. This is a short text."
    chunks = store._chunk_text(text)
    assert len(chunks) == 1
    assert chunks[0] == text


def test_chunk_text_splits_on_paragraph(store: KnowledgeStore) -> None:
    """Long text with paragraph boundaries splits at \\n\\n."""
    # Build text with paragraphs, each ~600 chars
    para = "A" * 600
    text = f"{para}\n\n{para}\n\n{para}"
    chunks = store._chunk_text(text)
    assert len(chunks) >= 2
    for chunk in chunks:
        assert len(chunk) <= store.CHUNK_SIZE + store.CHUNK_OVERLAP


def test_chunk_text_overlap(store: KnowledgeStore) -> None:
    """Consecutive chunks share CHUNK_OVERLAP characters."""
    # Create text that's 2500 chars (forces multiple chunks)
    text = "X" * 2500
    chunks = store._chunk_text(text)
    assert len(chunks) >= 2
    # With hard splits and overlap, the end of chunk[0] should overlap with start of chunk[1]
    overlap_region = chunks[0][-store.CHUNK_OVERLAP :]
    assert chunks[1].startswith(overlap_region)


# ---------------------------------------------------------------------------
# Ingest tests
# ---------------------------------------------------------------------------


async def test_ingest_doc_calls_embed_batch(
    store: KnowledgeStore, mock_pool: AsyncMock, mock_embedding: AsyncMock
) -> None:
    """ingest_doc chunks text and calls embed_batch with chunk contents."""
    mock_embedding.embed_batch.return_value = [[0.1] * 1536]

    conn = mock_pool._conn
    conn.execute = AsyncMock()

    doc = await store.ingest_doc("Test Doc", "Short content", source="manual")

    assert doc.title == "Test Doc"
    assert doc.content == "Short content"
    mock_embedding.embed_batch.assert_called_once()
    call_args = mock_embedding.embed_batch.call_args[0][0]
    assert isinstance(call_args, list)
    assert "Short content" in call_args[0]


# ---------------------------------------------------------------------------
# Search tests
# ---------------------------------------------------------------------------


async def test_search_similar_filters_threshold(
    store: KnowledgeStore, mock_pool: AsyncMock, mock_embedding: AsyncMock
) -> None:
    """search_similar only returns results above the similarity threshold."""
    import uuid
    from datetime import datetime, timezone

    mock_embedding.embed.return_value = [0.1] * 1536

    # Simulate DB returning rows -- the query already filters by threshold,
    # so we just verify the method calls embed and queries correctly
    high_sim_row = {
        "id": uuid.uuid4(),
        "doc_id": uuid.uuid4(),
        "content": "relevant chunk",
        "chunk_index": 0,
        "created_at": datetime.now(timezone.utc),
        "similarity": 0.85,
    }

    conn = mock_pool._conn
    conn.fetch = AsyncMock(return_value=[high_sim_row])

    results = await store.search_similar("test query")

    assert len(results) == 1
    assert results[0].similarity == 0.85
    assert results[0].chunk.content == "relevant chunk"
    mock_embedding.embed.assert_called_once_with("test query")


async def test_search_similar_empty_embedding(
    store: KnowledgeStore, mock_embedding: AsyncMock
) -> None:
    """search_similar returns empty list when embedding fails."""
    mock_embedding.embed.return_value = []

    results = await store.search_similar("test query")
    assert results == []


# ---------------------------------------------------------------------------
# Keyword trigger cache tests
# ---------------------------------------------------------------------------


async def test_keyword_trigger_cache_refresh(
    store: KnowledgeStore, mock_pool: AsyncMock
) -> None:
    """load_keyword_triggers caches results and only queries DB once within TTL."""
    import uuid
    from datetime import datetime, timezone

    trigger_row = {
        "id": uuid.uuid4(),
        "filename": "test.md",
        "keywords": ["python", "testing"],
        "content": "Test content",
        "trigger_type": "context",
        "is_active": True,
        "created_at": datetime.now(timezone.utc),
    }

    conn = mock_pool._conn
    conn.fetch = AsyncMock(return_value=[trigger_row])

    # First call -- hits DB
    triggers1 = await store.load_keyword_triggers()
    assert len(triggers1) == 1
    assert triggers1[0].filename == "test.md"

    # Second call within TTL -- should use cache (no additional DB call)
    triggers2 = await store.load_keyword_triggers()
    assert len(triggers2) == 1

    # DB should have been queried exactly once
    assert conn.fetch.call_count == 1


async def test_keyword_trigger_cache_invalidation(
    store: KnowledgeStore, mock_pool: AsyncMock
) -> None:
    """Adding a trigger invalidates the cache."""
    conn = mock_pool._conn
    conn.execute = AsyncMock()
    conn.fetch = AsyncMock(return_value=[])

    # Load triggers to populate cache
    await store.load_keyword_triggers()
    assert store._trigger_cache_time > 0

    # Add a trigger -- should invalidate
    await store.add_keyword_trigger("new.md", ["test"], "content")
    assert store._trigger_cache_time == 0
