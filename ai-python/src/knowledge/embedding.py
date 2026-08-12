"""Embedding client using OpenAI text-embedding-3-small via httpx."""

from __future__ import annotations

import httpx
import structlog

logger = structlog.get_logger()


class EmbeddingClient:
    """Generates embeddings via OpenAI-compatible API (OpenRouter or direct)."""

    def __init__(
        self,
        api_key: str,
        base_url: str = "https://openrouter.ai/api/v1",
    ) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._model = "openai/text-embedding-3-small"
        self._dimensions = 1536
        self._http = httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0))

    @property
    def dimensions(self) -> int:
        return self._dimensions

    async def embed(self, text: str) -> list[float]:
        """Generate embedding for a single text string. Returns 1536-dim vector."""
        try:
            resp = await self._http.post(
                f"{self._base_url}/embeddings",
                json={"model": self._model, "input": text},
                headers={
                    "Authorization": f"Bearer {self._api_key}",
                    "Content-Type": "application/json",
                },
            )
            resp.raise_for_status()
            data = resp.json()
            return data["data"][0]["embedding"]
        except Exception:
            logger.error("embedding_failed", text_len=len(text), exc_info=True)
            return []

    async def embed_batch(self, texts: list[str]) -> list[list[float]]:
        """Generate embeddings for multiple texts. Returns list of 1536-dim vectors."""
        if not texts:
            return []
        try:
            resp = await self._http.post(
                f"{self._base_url}/embeddings",
                json={"model": self._model, "input": texts},
                headers={
                    "Authorization": f"Bearer {self._api_key}",
                    "Content-Type": "application/json",
                },
            )
            resp.raise_for_status()
            data = resp.json()
            # Sort by index to maintain order
            sorted_data = sorted(data["data"], key=lambda x: x["index"])
            return [item["embedding"] for item in sorted_data]
        except Exception:
            logger.error("batch_embedding_failed", count=len(texts), exc_info=True)
            return [[] for _ in texts]

    async def close(self) -> None:
        await self._http.aclose()
