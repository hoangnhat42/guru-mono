import asyncio
from typing import Any

import structlog
from pydantic import BaseModel

logger = structlog.get_logger()


class ConversationEventBus:
    """Per-conversation async queue that decouples LLM pipeline from SSE transport."""

    def __init__(self) -> None:
        self._queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()

    async def emit(self, event_type: str, data: BaseModel | dict[str, Any]) -> None:
        """Emit a typed event to the stream."""
        if isinstance(data, BaseModel):
            serialized = data.model_dump(by_alias=True, exclude_none=True)
        else:
            serialized = data
        await self._queue.put({"type": event_type, "data": serialized})

    async def emit_done(self, data: BaseModel | dict[str, Any]) -> None:
        """Emit a done event and close the stream."""
        if isinstance(data, BaseModel):
            serialized = data.model_dump(by_alias=True, exclude_none=True)
        else:
            serialized = data
        await self._queue.put({"type": "done", "data": serialized})
        await self._queue.put(None)  # Sentinel to stop iteration

    async def emit_error(self, error: str) -> None:
        """Emit an error event and close the stream."""
        await self._queue.put({"type": "error", "data": {"error": error}})
        await self._queue.put(None)

    async def stream(self):
        """Async generator yielding events until sentinel is received."""
        while True:
            event = await self._queue.get()
            if event is None:
                break
            yield event
