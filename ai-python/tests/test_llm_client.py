"""Tests for OpenRouterClient -- streaming, retry, and error handling."""

import json
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest

from src.llm.client import OpenRouterClient
from src.llm.exceptions import OpenRouterError, RateLimitError


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_sse_chunk(content: str) -> str:
    """Build a single SSE `data: {...}` line containing the given content."""
    payload = {"choices": [{"delta": {"content": content}, "finish_reason": None}]}
    return f"data: {json.dumps(payload)}"


def _mock_stream_response(lines: list[str], status_code: int = 200):
    """Return an async context manager that yields a mock httpx response.

    The response has an async ``aiter_lines()`` method that yields *lines*.
    """
    response = AsyncMock()
    response.status_code = status_code

    async def _aiter_lines():
        for line in lines:
            yield line

    response.aiter_lines = _aiter_lines

    @asynccontextmanager
    async def _stream(*_args, **_kwargs):
        yield response

    return _stream


def _make_client(**overrides) -> OpenRouterClient:
    defaults = dict(
        api_key="test-key",
        base_url="https://openrouter.ai/api/v1",
        model="test/model",
        temperature=0.7,
        timeout=5,
        connect_timeout=2,
    )
    defaults.update(overrides)
    return OpenRouterClient(**defaults)


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_stream_chat_yields_tokens():
    """stream_chat yields token strings from SSE data lines."""
    lines = [
        _make_sse_chunk("Hello"),
        _make_sse_chunk(" world"),
        _make_sse_chunk("!"),
        "data: [DONE]",
    ]
    client = _make_client()
    client._client = MagicMock()
    client._client.stream = _mock_stream_response(lines)

    tokens = [t async for t in client.stream_chat([{"role": "user", "content": "hi"}])]
    assert tokens == ["Hello", " world", "!"]


@pytest.mark.asyncio
async def test_stream_chat_skips_empty_and_keepalive():
    """Empty lines and keepalive comments (: prefix) are ignored."""
    lines = [
        "",
        ": keepalive",
        _make_sse_chunk("A"),
        "",
        ": ping",
        _make_sse_chunk("B"),
        "data: [DONE]",
    ]
    client = _make_client()
    client._client = MagicMock()
    client._client.stream = _mock_stream_response(lines)

    tokens = [t async for t in client.stream_chat([{"role": "user", "content": "hi"}])]
    assert tokens == ["A", "B"]


@pytest.mark.asyncio
async def test_retry_on_rate_limit():
    """429 on first attempt triggers retry; second attempt succeeds."""
    fail_response = AsyncMock()
    fail_response.status_code = 429

    ok_lines = [_make_sse_chunk("ok"), "data: [DONE]"]
    ok_response = AsyncMock()
    ok_response.status_code = 200

    async def _ok_aiter_lines():
        for line in ok_lines:
            yield line

    ok_response.aiter_lines = _ok_aiter_lines

    call_count = 0

    @asynccontextmanager
    async def _stream(*_a, **_kw):
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            yield fail_response
        else:
            yield ok_response

    client = _make_client()
    client._client = MagicMock()
    client._client.stream = _stream

    tokens = [t async for t in client.stream_chat([{"role": "user", "content": "hi"}])]
    assert tokens == ["ok"]
    assert call_count == 2


@pytest.mark.asyncio
async def test_retry_on_connect_error():
    """ConnectError on first attempt triggers retry; second attempt succeeds."""
    ok_lines = [_make_sse_chunk("recovered"), "data: [DONE]"]
    ok_response = AsyncMock()
    ok_response.status_code = 200

    async def _ok_aiter_lines():
        for line in ok_lines:
            yield line

    ok_response.aiter_lines = _ok_aiter_lines

    call_count = 0

    @asynccontextmanager
    async def _stream(*_a, **_kw):
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            raise httpx.ConnectError("connection refused")
        yield ok_response

    client = _make_client()
    client._client = MagicMock()
    client._client.stream = _stream

    tokens = [t async for t in client.stream_chat([{"role": "user", "content": "hi"}])]
    assert tokens == ["recovered"]
    assert call_count == 2


@pytest.mark.asyncio
async def test_no_retry_on_400():
    """400 raises OpenRouterError immediately -- no retry."""
    call_count = 0

    @asynccontextmanager
    async def _stream(*_a, **_kw):
        nonlocal call_count
        call_count += 1
        resp = AsyncMock()
        resp.status_code = 400
        yield resp

    client = _make_client()
    client._client = MagicMock()
    client._client.stream = _stream

    with pytest.raises(OpenRouterError) as exc_info:
        async for _ in client.stream_chat([{"role": "user", "content": "hi"}]):
            pass  # pragma: no cover

    assert exc_info.value.status_code == 400
    assert call_count == 1


@pytest.mark.asyncio
async def test_no_retry_on_401():
    """401 raises OpenRouterError immediately -- no retry."""
    call_count = 0

    @asynccontextmanager
    async def _stream(*_a, **_kw):
        nonlocal call_count
        call_count += 1
        resp = AsyncMock()
        resp.status_code = 401
        yield resp

    client = _make_client()
    client._client = MagicMock()
    client._client.stream = _stream

    with pytest.raises(OpenRouterError) as exc_info:
        async for _ in client.stream_chat([{"role": "user", "content": "hi"}]):
            pass  # pragma: no cover

    assert exc_info.value.status_code == 401
    assert call_count == 1


@pytest.mark.asyncio
async def test_stream_chat_handles_invalid_json():
    """Invalid JSON in SSE data is skipped; valid tokens still yielded."""
    lines = [
        _make_sse_chunk("before"),
        "data: {not valid json!!!",
        _make_sse_chunk("after"),
        "data: [DONE]",
    ]
    client = _make_client()
    client._client = MagicMock()
    client._client.stream = _mock_stream_response(lines)

    tokens = [t async for t in client.stream_chat([{"role": "user", "content": "hi"}])]
    assert tokens == ["before", "after"]


@pytest.mark.asyncio
async def test_client_close():
    """close() calls aclose() on the underlying httpx client."""
    client = _make_client()
    client._client = AsyncMock()
    await client.close()
    client._client.aclose.assert_awaited_once()
