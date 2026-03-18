"""SessionManager: in-memory LRU session cache with DB fallback and fire-and-forget persistence."""

from __future__ import annotations

import asyncio
import time

import structlog

from src.memory.store import MessageStore
from src.memory.types import ChatMessage, ChatSession, _utcnow

logger = structlog.get_logger()


class SessionManager:
    """In-memory LRU session cache with DB fallback and fire-and-forget persistence."""

    def __init__(self, store: MessageStore, max_sessions: int = 15):
        self._store = store
        self._max_sessions = max_sessions
        self._cache: dict[str, ChatSession] = {}
        self._access_order: dict[str, float] = {}  # container_id -> timestamp
        self._lock = asyncio.Lock()
        self._pending_tasks: set[asyncio.Task] = set()

    async def get_or_create(self, container_id: str) -> ChatSession:
        """Get session from cache or load from DB. Creates in-memory session if no DB record."""
        async with self._lock:
            if container_id in self._cache:
                self._access_order[container_id] = time.time()
                return self._cache[container_id]

        # Load from DB outside lock
        session = await self._store.load_session(container_id)
        if session is None:
            session = ChatSession(container_id=container_id)

        async with self._lock:
            # Double-check after reacquiring lock
            if container_id in self._cache:
                return self._cache[container_id]
            if len(self._cache) >= self._max_sessions:
                self._evict_oldest()
            self._cache[container_id] = session
            self._access_order[container_id] = time.time()
        return session

    async def add_message(
        self, session: ChatSession, role: str, content: str, token_count: int = 0
    ) -> ChatMessage:
        """Add message to session and fire-and-forget persist to DB."""
        msg = ChatMessage(role=role, content=content, token_count=token_count)
        session.messages.append(msg)
        session.updated_at = _utcnow()
        # Fire-and-forget DB persist
        task = asyncio.create_task(
            self._store.persist_message(session.id, role, content, token_count)
        )
        self._pending_tasks.add(task)
        task.add_done_callback(self._pending_tasks.discard)
        return msg

    def _evict_oldest(self) -> None:
        """Remove least recently accessed session from cache."""
        if not self._access_order:
            return
        oldest = min(self._access_order, key=self._access_order.get)  # type: ignore[arg-type]
        del self._cache[oldest]
        del self._access_order[oldest]
        logger.info("session_evicted", container_id=oldest)

    async def shutdown(self) -> None:
        """Await all pending DB persist tasks on service shutdown."""
        if self._pending_tasks:
            logger.info("awaiting_pending_persists", count=len(self._pending_tasks))
            await asyncio.gather(*self._pending_tasks, return_exceptions=True)
