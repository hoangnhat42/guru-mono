"""OpenRouter LLM client with SSE streaming and tenacity retry."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator

import httpx
import structlog
from tenacity import (
    AsyncRetrying,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential,
)

from src.llm.exceptions import OpenRouterError, RateLimitError

logger = structlog.get_logger()

# HTTP status codes that should NOT be retried.
_NON_RETRYABLE = frozenset({400, 401, 403, 404})


class OpenRouterClient:
    """Async streaming client for the OpenRouter chat completions API."""

    def __init__(
        self,
        api_key: str,
        base_url: str,
        model: str,
        temperature: float,
        timeout: int = 600,
        connect_timeout: int = 30,
    ) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._model = model
        self._temperature = temperature
        self._client = httpx.AsyncClient(
            timeout=httpx.Timeout(timeout, connect=connect_timeout),
        )

    async def close(self) -> None:
        """Shutdown the underlying httpx client."""
        await self._client.aclose()

    # ------------------------------------------------------------------
    # Public streaming interface
    # ------------------------------------------------------------------

    async def stream_chat(
        self,
        messages: list[dict],
        model: str | None = None,
        temperature: float | None = None,
    ) -> AsyncIterator[str]:
        """Stream token chunks from OpenRouter.

        Yields plain-text token strings. Retries automatically on rate-limit
        (429), connection errors, and read timeouts -- up to 3 attempts with
        exponential backoff.

        Optional *model* and *temperature* override the client defaults for
        this single request (used by multi-agent routing).
        """
        async for attempt in AsyncRetrying(
            stop=stop_after_attempt(3),
            wait=wait_exponential(multiplier=1, min=1, max=30),
            retry=retry_if_exception_type(
                (RateLimitError, httpx.ConnectError, httpx.ReadTimeout)
            ),
            before_sleep=lambda rs: logger.warning(
                "retrying_openrouter", attempt=rs.attempt_number
            ),
            reraise=True,
        ):
            with attempt:
                async for token in self._do_stream(messages, model=model, temperature=temperature):
                    yield token

    # ------------------------------------------------------------------
    # Internal streaming logic
    # ------------------------------------------------------------------

    async def _do_stream(
        self,
        messages: list[dict],
        model: str | None = None,
        temperature: float | None = None,
    ) -> AsyncIterator[str]:
        url = f"{self._base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
            "Accept": "text/event-stream",
        }
        body = {
            "model": model or self._model,
            "messages": messages,
            "stream": True,
            "temperature": temperature if temperature is not None else self._temperature,
            "max_tokens": 16000,
        }

        async with self._client.stream("POST", url, headers=headers, json=body) as response:
            status = response.status_code

            if status == 429:
                raise RateLimitError()

            if status in (502, 503):
                raise OpenRouterError(
                    f"OpenRouter returned {status}", status_code=status
                )

            if status != 200:
                raise OpenRouterError(
                    f"OpenRouter returned {status}", status_code=status
                )

            async for line in response.aiter_lines():
                # Skip empty lines and keepalive comments
                if not line or line.startswith(":"):
                    continue

                if not line.startswith("data: "):
                    continue

                payload = line[len("data: "):]

                if payload == "[DONE]":
                    break

                try:
                    chunk = json.loads(payload)
                except json.JSONDecodeError:
                    logger.warning("invalid_sse_json", payload=payload[:120])
                    continue

                for choice in chunk.get("choices", []):
                    content = choice.get("delta", {}).get("content", "")
                    if content:
                        yield content
