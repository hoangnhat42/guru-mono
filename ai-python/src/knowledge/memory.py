"""Agent memory persistence -- stores learned patterns across sessions."""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone

import asyncpg
import structlog

logger = structlog.get_logger()

MAX_ENTRIES_PER_CONTAINER = 20

VALID_CATEGORIES = frozenset({
    "tech_stack",
    "error_pattern",
    "code_pattern",
    "convention",
})


@dataclass
class MemoryEntry:
    """A single agent memory entry."""
    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    container_id: str = ""
    category: str = ""          # one of VALID_CATEGORIES
    key: str = ""               # short identifier (e.g. "prefers-tailwind")
    content: str = ""           # detailed memory content
    created_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


class AgentMemoryStore:
    """DB CRUD for agent memory entries, keyed by (container_id, category)."""

    def __init__(self, pool: asyncpg.Pool) -> None:
        self._pool = pool

    async def ensure_table(self) -> None:
        """Create agent_memory table if it does not exist."""
        async with self._pool.acquire() as conn:
            await conn.execute("""
                CREATE TABLE IF NOT EXISTS agent_memory (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    container_id TEXT NOT NULL,
                    category TEXT NOT NULL,
                    key TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TIMESTAMPTZ DEFAULT now(),
                    updated_at TIMESTAMPTZ DEFAULT now(),
                    UNIQUE (container_id, category, key)
                )
            """)
            await conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_agent_memory_container
                ON agent_memory (container_id)
            """)
        logger.info("agent_memory_table_ensured")

    async def store(self, entry: MemoryEntry) -> None:
        """Upsert a memory entry. If (container_id, category, key) exists, update content.

        After upsert, enforce MAX_ENTRIES_PER_CONTAINER by deleting oldest entries.
        """
        if entry.category not in VALID_CATEGORIES:
            logger.warning("invalid_memory_category", category=entry.category)
            return
        try:
            async with self._pool.acquire() as conn:
                await conn.execute("""
                    INSERT INTO agent_memory (id, container_id, category, key, content)
                    VALUES ($1::uuid, $2, $3, $4, $5)
                    ON CONFLICT (container_id, category, key)
                    DO UPDATE SET content = EXCLUDED.content, updated_at = now()
                """, uuid.UUID(entry.id), entry.container_id, entry.category,
                    entry.key, entry.content)

                # Enforce max entries per container (LRU eviction by updated_at)
                await conn.execute("""
                    DELETE FROM agent_memory
                    WHERE id IN (
                        SELECT id FROM agent_memory
                        WHERE container_id = $1
                        ORDER BY updated_at DESC
                        OFFSET $2
                    )
                """, entry.container_id, MAX_ENTRIES_PER_CONTAINER)
        except Exception:
            logger.error("memory_store_failed", container_id=entry.container_id, exc_info=True)

    async def load(self, container_id: str) -> list[MemoryEntry]:
        """Load all memory entries for a container, ordered by category then updated_at DESC."""
        try:
            async with self._pool.acquire() as conn:
                rows = await conn.fetch("""
                    SELECT id, container_id, category, key, content, created_at, updated_at
                    FROM agent_memory
                    WHERE container_id = $1
                    ORDER BY category, updated_at DESC
                """, container_id)
                return [
                    MemoryEntry(
                        id=str(r["id"]),
                        container_id=r["container_id"],
                        category=r["category"],
                        key=r["key"],
                        content=r["content"],
                        created_at=r["created_at"],
                        updated_at=r["updated_at"],
                    )
                    for r in rows
                ]
        except Exception:
            logger.error("memory_load_failed", container_id=container_id, exc_info=True)
            return []

    async def delete(self, entry_id: str) -> bool:
        """Delete a specific memory entry. Returns True if deleted."""
        try:
            async with self._pool.acquire() as conn:
                result = await conn.execute(
                    "DELETE FROM agent_memory WHERE id = $1::uuid",
                    uuid.UUID(entry_id),
                )
                return result == "DELETE 1"
        except Exception:
            logger.error("memory_delete_failed", entry_id=entry_id, exc_info=True)
            return False

    async def clear_container(self, container_id: str) -> int:
        """Delete all memory entries for a container. Returns count deleted."""
        try:
            async with self._pool.acquire() as conn:
                result = await conn.execute(
                    "DELETE FROM agent_memory WHERE container_id = $1",
                    container_id,
                )
                count = int(result.split()[-1])
                return count
        except Exception:
            logger.error("memory_clear_failed", container_id=container_id, exc_info=True)
            return 0
