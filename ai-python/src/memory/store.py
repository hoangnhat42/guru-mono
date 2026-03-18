import uuid
from datetime import datetime, timezone

import asyncpg
import structlog

from src.memory.types import ChatMessage, ChatSession

logger = structlog.get_logger()


class MessageStore:
    """DB CRUD for chat_sessions and messages tables."""

    def __init__(self, pool: asyncpg.Pool):
        self._pool = pool

    async def load_session(self, container_id: str) -> ChatSession | None:
        """Load active session with recent messages from DB. Returns None if no session exists."""
        async with self._pool.acquire() as conn:
            row = await conn.fetchrow(
                """SELECT id, container_id, title, is_active, created_at, updated_at
                   FROM chat_sessions
                   WHERE container_id = $1 AND is_active = true
                   ORDER BY updated_at DESC LIMIT 1""",
                container_id,
            )
            if not row:
                return None
            session_id = row["id"]
            msg_rows = await conn.fetch(
                """SELECT id, role, content, token_count, created_at
                   FROM messages
                   WHERE chat_session_id = $1
                   ORDER BY created_at ASC
                   LIMIT 60""",
                session_id,
            )
            messages = [
                ChatMessage(
                    id=str(r["id"]),
                    role=r["role"],
                    content=r["content"],
                    token_count=r["token_count"] or 0,
                    timestamp=r["created_at"],
                )
                for r in msg_rows
            ]
            return ChatSession(
                id=str(session_id),
                container_id=container_id,
                messages=messages,
                title=row["title"] or "",
                is_active=row["is_active"],
                created_at=row["created_at"],
                updated_at=row["updated_at"],
            )

    async def persist_message(
        self, session_id: str, role: str, content: str, token_count: int = 0
    ) -> None:
        """Insert a message row and touch session updated_at. Fire-and-forget safe."""
        try:
            async with self._pool.acquire() as conn:
                await conn.execute(
                    """INSERT INTO messages (chat_session_id, role, content, token_count)
                       VALUES ($1::uuid, $2, $3, $4)""",
                    uuid.UUID(session_id),
                    role,
                    content,
                    token_count,
                )
                await conn.execute(
                    """UPDATE chat_sessions SET updated_at = $1 WHERE id = $2::uuid""",
                    datetime.now(timezone.utc),
                    uuid.UUID(session_id),
                )
        except Exception:
            logger.error(
                "persist_message_failed", session_id=session_id, exc_info=True
            )
