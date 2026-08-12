"""Integration tests for knowledge base wiring into InstructionLoader and ContextBuilder."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.knowledge.types import DocChunk, KeywordTrigger, SimilarChunk
from src.prompts.instruction_loader import InstructionLoader
from src.prompts.context_builder import ContextBuilder


# ---------------------------------------------------------------------------
# InstructionLoader + DB triggers
# ---------------------------------------------------------------------------


@pytest.fixture
def mock_knowledge_store():
    store = AsyncMock()
    store.load_keyword_triggers = AsyncMock(return_value=[])
    store.search_similar = AsyncMock(return_value=[])
    return store


@pytest.fixture
def loader_with_db(mock_knowledge_store):
    return InstructionLoader("/tmp/nonexistent", knowledge_store=mock_knowledge_store)


@pytest.fixture
def loader_without_db():
    return InstructionLoader("/tmp/nonexistent")


def test_instruction_loader_with_db_triggers(loader_with_db, mock_knowledge_store):
    """DB-backed triggers supplement static triggers when keywords match."""
    mock_knowledge_store.load_keyword_triggers.return_value = [
        KeywordTrigger(
            id="t1",
            filename="docker_trigger.md",
            keywords=["docker"],
            content="Docker guide content",
            trigger_type="context",
            is_active=True,
        )
    ]

    examples, context = asyncio.run(
        loader_with_db.analyze_user_request_with_db("how to use docker")
    )

    assert "docker_trigger.md" in context
    mock_knowledge_store.load_keyword_triggers.assert_awaited_once()


def test_instruction_loader_without_db_falls_back(loader_without_db):
    """Without KnowledgeStore, async method falls back to static triggers only."""
    examples, context = asyncio.run(
        loader_without_db.analyze_user_request_with_db("refactor code")
    )

    # Static EXAMPLE_TRIGGERS has "refactor" -> refactoring_examples.md
    # But files don't exist on disk, so they won't be in the examples list
    # The key test is that it doesn't crash without a knowledge store
    assert isinstance(examples, list)
    assert isinstance(context, list)


def test_max_keyword_docs_limit(loader_with_db, mock_knowledge_store):
    """Total keyword-matched docs should not exceed MAX_KEYWORD_DOCS (3)."""
    # Create 10 triggers that all match "test"
    triggers = [
        KeywordTrigger(
            id=f"t{i}",
            filename=f"trigger_{i}.md",
            keywords=["test"],
            content=f"Content {i}",
            trigger_type="context",
            is_active=True,
        )
        for i in range(10)
    ]
    mock_knowledge_store.load_keyword_triggers.return_value = triggers

    examples, context = asyncio.run(
        loader_with_db.analyze_user_request_with_db("test something")
    )

    total = len(examples) + len(context)
    assert total <= 3


def test_db_trigger_failure_falls_back(loader_with_db, mock_knowledge_store):
    """If DB trigger loading fails, static triggers still work."""
    mock_knowledge_store.load_keyword_triggers.side_effect = RuntimeError("DB down")

    examples, context = asyncio.run(
        loader_with_db.analyze_user_request_with_db("refactor code")
    )

    # Should not raise, returns static results
    assert isinstance(examples, list)
    assert isinstance(context, list)


# ---------------------------------------------------------------------------
# ContextBuilder + RAG
# ---------------------------------------------------------------------------


@pytest.fixture
def mock_backend():
    backend = AsyncMock()
    backend.get_file_tree = AsyncMock(return_value=[])
    backend.get_backend_status = AsyncMock(return_value={})
    backend.get_phases = AsyncMock(return_value=[])
    backend.get_documents = AsyncMock(return_value=[])
    return backend


def test_context_builder_rag_injection(mock_backend, mock_knowledge_store):
    """RAG results are injected into the system prompt when available."""
    mock_knowledge_store.search_similar.return_value = [
        SimilarChunk(
            chunk=DocChunk(
                id="c1", doc_id="d1", content="Docker best practices", chunk_index=0
            ),
            similarity=0.85,
        )
    ]

    loader = InstructionLoader("/tmp/nonexistent")
    builder = ContextBuilder(mock_backend, loader, knowledge_store=mock_knowledge_store)

    result = asyncio.run(
        builder.build_system_prompt("container-1", "how to use docker")
    )

    assert "RAG KNOWLEDGE" in result
    assert "Docker best practices" in result
    assert "0.85" in result
    mock_knowledge_store.search_similar.assert_awaited_once()


def test_context_builder_rag_empty_graceful(mock_backend, mock_knowledge_store):
    """Empty RAG results don't add RAG section to prompt."""
    mock_knowledge_store.search_similar.return_value = []

    loader = InstructionLoader("/tmp/nonexistent")
    builder = ContextBuilder(mock_backend, loader, knowledge_store=mock_knowledge_store)

    result = asyncio.run(
        builder.build_system_prompt("container-1", "hello world")
    )

    assert "RAG KNOWLEDGE" not in result


def test_context_builder_rag_failure_graceful(mock_backend, mock_knowledge_store):
    """RAG search failure doesn't crash prompt building."""
    mock_knowledge_store.search_similar.side_effect = RuntimeError("search failed")

    loader = InstructionLoader("/tmp/nonexistent")
    builder = ContextBuilder(mock_backend, loader, knowledge_store=mock_knowledge_store)

    result = asyncio.run(
        builder.build_system_prompt("container-1", "test query")
    )

    # Should not raise, just skip RAG section
    assert "RAG KNOWLEDGE" not in result
    assert isinstance(result, str)


def test_context_builder_without_knowledge_store(mock_backend):
    """ContextBuilder works normally without KnowledgeStore (backward compat)."""
    loader = InstructionLoader("/tmp/nonexistent")
    builder = ContextBuilder(mock_backend, loader)

    result = asyncio.run(
        builder.build_system_prompt("container-1", "hello")
    )

    assert isinstance(result, str)
    assert "RAG KNOWLEDGE" not in result
