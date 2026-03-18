"""Tests for Condenser: token counting, budget-aware condensation, LLM summarization."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

from src.memory.condenser import (
    DEFAULT_CONTEXT_WINDOW,
    MODEL_CONTEXT_WINDOWS,
    Condenser,
)
from src.memory.types import ChatMessage


def _make_mock_llm() -> AsyncMock:
    """Create a mock LLM client with stream_chat as an async generator."""
    client = AsyncMock()

    async def _stream_chat(messages: list[dict[str, str]]):
        yield "Summary"
        yield " of"
        yield " conversation."

    client.stream_chat = _stream_chat
    return client


def _make_condenser(
    llm_client: object | None = None,
    condensation_model: str = "openai/gpt-4o-mini",
    active_model: str = "minimax/minimax-m2.5",
) -> Condenser:
    if llm_client is None:
        llm_client = _make_mock_llm()
    return Condenser(llm_client, condensation_model, active_model)


# ---- Token counting tests ----


def test_count_tokens():
    """count_tokens returns a positive integer for non-empty text."""
    condenser = _make_condenser()
    count = condenser.count_tokens("Hello, world!")
    assert isinstance(count, int)
    assert count > 0


def test_count_tokens_empty():
    """count_tokens returns 0 for empty text."""
    condenser = _make_condenser()
    assert condenser.count_tokens("") == 0


def test_count_messages_tokens():
    """count_messages_tokens sums across multiple ChatMessages."""
    condenser = _make_condenser()
    messages = [
        ChatMessage(role="user", content="Hello"),
        ChatMessage(role="assistant", content="Hi there, how can I help?"),
    ]
    total = condenser.count_messages_tokens(messages)
    assert total > 0
    # Should be sum of individual counts
    expected = condenser.count_tokens("Hello") + condenser.count_tokens(
        "Hi there, how can I help?"
    )
    assert total == expected


# ---- Context window tests ----


def test_get_context_window_known_model():
    """Known model returns its context window."""
    condenser = _make_condenser(active_model="minimax/minimax-m2.5")
    assert condenser.get_context_window() == 1_000_000


def test_get_context_window_unknown_model():
    """Unknown model falls back to DEFAULT_CONTEXT_WINDOW."""
    condenser = _make_condenser(active_model="unknown/model-xyz")
    assert condenser.get_context_window() == DEFAULT_CONTEXT_WINDOW


# ---- prepare_messages tests ----


@pytest.mark.asyncio
async def test_prepare_messages_empty():
    """Empty messages list returns empty list."""
    condenser = _make_condenser()
    result = await condenser.prepare_messages([])
    assert result == []


@pytest.mark.asyncio
async def test_prepare_messages_under_budget():
    """Messages that fit in budget are returned as-is (no condensation)."""
    condenser = _make_condenser()
    messages = [
        ChatMessage(role="user", content="Build me a todo app"),
        ChatMessage(role="assistant", content="Sure, I'll create a todo app."),
    ]
    result = await condenser.prepare_messages(messages)

    assert len(result) == 2
    assert result[0] == {"role": "user", "content": "Build me a todo app"}
    assert result[1] == {"role": "assistant", "content": "Sure, I'll create a todo app."}


@pytest.mark.asyncio
async def test_prepare_messages_over_budget_triggers_condensation():
    """Messages exceeding budget trigger condensation of older half."""
    llm_client = _make_mock_llm()
    condenser = _make_condenser(llm_client=llm_client)

    # Monkeypatch to small context window so messages exceed budget
    with patch.object(condenser, "get_context_window", return_value=100):
        messages = [
            ChatMessage(role="user", content="A " * 50),  # lots of tokens
            ChatMessage(role="assistant", content="B " * 50),
            ChatMessage(role="user", content="C " * 50),
            ChatMessage(role="assistant", content="D " * 50),
        ]
        result = await condenser.prepare_messages(messages)

    # First message should be summary system message
    assert result[0]["role"] == "system"
    assert "Previous conversation summary" in result[0]["content"]
    assert "Summary of conversation." in result[0]["content"]

    # Recent messages (second half) preserved
    assert len(result) == 3  # 1 summary + 2 recent
    assert result[1]["role"] == "user"
    assert result[2]["role"] == "assistant"


# ---- _summarize tests ----


@pytest.mark.asyncio
async def test_summarize_caps_output():
    """stream_chat yielding 3000+ tokens gets truncated at 2000 parts."""

    async def _long_stream(messages: list[dict[str, str]]):
        for i in range(3000):
            yield f"token{i} "

    llm_client = AsyncMock()
    llm_client.stream_chat = _long_stream

    condenser = _make_condenser(llm_client=llm_client)
    messages = [ChatMessage(role="user", content="hello")]

    summary = await condenser._summarize(messages)

    # Should contain at most 2001 parts joined (breaks after 2000)
    parts = summary.split(" ")
    # The 2001st token is appended before the break check, so we get 2001 parts
    # (the last one is empty string from trailing space)
    assert len([p for p in parts if p]) <= 2001
