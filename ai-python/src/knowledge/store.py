"""Knowledge store with CRUD, chunking, pgvector similarity search, and keyword triggers."""

from __future__ import annotations

import time
import uuid

import asyncpg
import structlog

from src.knowledge.embedding import EmbeddingClient
from src.knowledge.types import DocChunk, KeywordTrigger, KnowledgeDoc, SimilarChunk

logger = structlog.get_logger()


class KnowledgeStore:
    """DB CRUD for knowledge documents, chunks with pgvector, and keyword triggers."""

    CHUNK_SIZE = 1000  # characters per chunk
    CHUNK_OVERLAP = 200  # character overlap between chunks
    MAX_DOC_SIZE = 4096  # 4KB max per doc
    MAX_KEYWORD_DOCS = 3  # max keyword-matched docs per request
    SIMILARITY_THRESHOLD = 0.7
    TOP_K = 3
    TRIGGER_CACHE_TTL = 60  # seconds

    def __init__(self, pool: asyncpg.Pool, embedding: EmbeddingClient) -> None:
        self._pool = pool
        self._embedding = embedding
        self._trigger_cache: list[KeywordTrigger] = []
        self._trigger_cache_time: float = 0.0

    async def ensure_tables(self) -> None:
        """Create knowledge tables and pgvector extension if they don't exist."""
        try:
            async with self._pool.acquire() as conn:
                await conn.execute("CREATE EXTENSION IF NOT EXISTS vector")
                await conn.execute(
                    """CREATE TABLE IF NOT EXISTS knowledge_docs (
                        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        title TEXT NOT NULL,
                        content TEXT NOT NULL,
                        source TEXT DEFAULT '',
                        created_at TIMESTAMPTZ DEFAULT now(),
                        updated_at TIMESTAMPTZ DEFAULT now()
                    )"""
                )
                await conn.execute(
                    """CREATE TABLE IF NOT EXISTS doc_chunks (
                        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        doc_id UUID REFERENCES knowledge_docs(id) ON DELETE CASCADE,
                        content TEXT NOT NULL,
                        chunk_index INT NOT NULL,
                        embedding vector(1536),
                        created_at TIMESTAMPTZ DEFAULT now()
                    )"""
                )
                await conn.execute(
                    """CREATE TABLE IF NOT EXISTS keyword_triggers (
                        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        filename TEXT NOT NULL,
                        keywords TEXT[] NOT NULL,
                        content TEXT NOT NULL,
                        trigger_type TEXT DEFAULT 'context',
                        is_active BOOLEAN DEFAULT true,
                        created_at TIMESTAMPTZ DEFAULT now()
                    )"""
                )
                # IVFFlat index for cosine similarity search
                await conn.execute(
                    """CREATE INDEX IF NOT EXISTS idx_chunks_embedding
                       ON doc_chunks USING ivfflat (embedding vector_cosine_ops)
                       WITH (lists = 10)"""
                )
            logger.info("knowledge_tables_ensured")
        except Exception:
            logger.error("ensure_tables_failed", exc_info=True)
            raise

    def _chunk_text(self, text: str) -> list[str]:
        """Split text into chunks of CHUNK_SIZE chars with CHUNK_OVERLAP overlap.

        Splits on paragraph boundaries (\\n\\n) when possible, otherwise on
        sentence boundaries ('. '), otherwise hard split at CHUNK_SIZE.
        """
        if len(text) <= self.CHUNK_SIZE:
            return [text]

        chunks: list[str] = []
        start = 0

        while start < len(text):
            end = start + self.CHUNK_SIZE

            if end >= len(text):
                chunks.append(text[start:])
                break

            segment = text[start:end]

            # Try paragraph boundary
            para_idx = segment.rfind("\n\n")
            if para_idx > self.CHUNK_SIZE // 2:
                end = start + para_idx + 2  # include the \n\n
            else:
                # Try sentence boundary
                sent_idx = segment.rfind(". ")
                if sent_idx > self.CHUNK_SIZE // 2:
                    end = start + sent_idx + 2  # include '. '
                # else: hard split at CHUNK_SIZE (end stays as is)

            chunks.append(text[start:end])
            start = end - self.CHUNK_OVERLAP
            if start < 0:
                start = 0

        return chunks

    async def ingest_doc(
        self, title: str, content: str, source: str = "manual"
    ) -> KnowledgeDoc:
        """Ingest a knowledge document: truncate, store, chunk, embed, and save chunks."""
        content = content[: self.MAX_DOC_SIZE]
        doc_id = str(uuid.uuid4())

        try:
            async with self._pool.acquire() as conn:
                await conn.execute(
                    """INSERT INTO knowledge_docs (id, title, content, source)
                       VALUES ($1::uuid, $2, $3, $4)""",
                    uuid.UUID(doc_id),
                    title,
                    content,
                    source,
                )

            chunks = self._chunk_text(content)
            embeddings = await self._embedding.embed_batch(chunks)

            async with self._pool.acquire() as conn:
                for i, (chunk_text, emb) in enumerate(zip(chunks, embeddings)):
                    emb_str = f"[{','.join(str(v) for v in emb)}]" if emb else None
                    await conn.execute(
                        """INSERT INTO doc_chunks (doc_id, content, chunk_index, embedding)
                           VALUES ($1::uuid, $2, $3, $4::vector)""",
                        uuid.UUID(doc_id),
                        chunk_text,
                        i,
                        emb_str,
                    )

            logger.info("doc_ingested", doc_id=doc_id, title=title, chunks=len(chunks))
            return KnowledgeDoc(id=doc_id, title=title, content=content, source=source)
        except Exception:
            logger.error("ingest_doc_failed", title=title, exc_info=True)
            raise

    async def delete_doc(self, doc_id: str) -> bool:
        """Delete a knowledge document (cascade deletes chunks). Returns True if deleted."""
        try:
            async with self._pool.acquire() as conn:
                result = await conn.execute(
                    "DELETE FROM knowledge_docs WHERE id = $1::uuid",
                    uuid.UUID(doc_id),
                )
                deleted = result == "DELETE 1"
                if deleted:
                    logger.info("doc_deleted", doc_id=doc_id)
                return deleted
        except Exception:
            logger.error("delete_doc_failed", doc_id=doc_id, exc_info=True)
            return False

    async def search_similar(
        self,
        query: str,
        top_k: int | None = None,
        threshold: float | None = None,
    ) -> list[SimilarChunk]:
        """Embed query and search for similar chunks using pgvector cosine similarity."""
        top_k = top_k or self.TOP_K
        threshold = threshold or self.SIMILARITY_THRESHOLD

        query_embedding = await self._embedding.embed(query)
        if not query_embedding:
            return []

        emb_str = f"[{','.join(str(v) for v in query_embedding)}]"

        try:
            async with self._pool.acquire() as conn:
                rows = await conn.fetch(
                    """SELECT c.id, c.doc_id, c.content, c.chunk_index, c.created_at,
                              1 - (c.embedding <=> $1::vector) AS similarity
                       FROM doc_chunks c
                       WHERE 1 - (c.embedding <=> $1::vector) > $2
                       ORDER BY c.embedding <=> $1::vector
                       LIMIT $3""",
                    emb_str,
                    threshold,
                    top_k,
                )

            results = []
            for row in rows:
                chunk = DocChunk(
                    id=str(row["id"]),
                    doc_id=str(row["doc_id"]),
                    content=row["content"],
                    chunk_index=row["chunk_index"],
                    created_at=row["created_at"],
                )
                results.append(SimilarChunk(chunk=chunk, similarity=row["similarity"]))

            logger.info("search_similar", query_len=len(query), results=len(results))
            return results
        except Exception:
            logger.error("search_similar_failed", exc_info=True)
            return []

    async def load_keyword_triggers(self) -> list[KeywordTrigger]:
        """Load active keyword triggers from DB with 60s cache TTL."""
        now = time.monotonic()
        if self._trigger_cache and (now - self._trigger_cache_time) < self.TRIGGER_CACHE_TTL:
            return self._trigger_cache

        try:
            async with self._pool.acquire() as conn:
                rows = await conn.fetch(
                    "SELECT * FROM keyword_triggers WHERE is_active = true"
                )

            self._trigger_cache = [
                KeywordTrigger(
                    id=str(row["id"]),
                    filename=row["filename"],
                    keywords=list(row["keywords"]),
                    content=row["content"],
                    trigger_type=row["trigger_type"],
                    is_active=row["is_active"],
                    created_at=row["created_at"],
                )
                for row in rows
            ]
            self._trigger_cache_time = now
            logger.info("keyword_triggers_loaded", count=len(self._trigger_cache))
            return self._trigger_cache
        except Exception:
            logger.error("load_keyword_triggers_failed", exc_info=True)
            return self._trigger_cache  # return stale cache on error

    async def add_keyword_trigger(
        self,
        filename: str,
        keywords: list[str],
        content: str,
        trigger_type: str = "context",
    ) -> KeywordTrigger:
        """Insert a new keyword trigger and invalidate cache."""
        trigger_id = str(uuid.uuid4())

        try:
            async with self._pool.acquire() as conn:
                await conn.execute(
                    """INSERT INTO keyword_triggers (id, filename, keywords, content, trigger_type)
                       VALUES ($1::uuid, $2, $3, $4, $5)""",
                    uuid.UUID(trigger_id),
                    filename,
                    keywords,
                    content,
                    trigger_type,
                )

            self._trigger_cache_time = 0  # invalidate cache
            logger.info("keyword_trigger_added", trigger_id=trigger_id, filename=filename)
            return KeywordTrigger(
                id=trigger_id,
                filename=filename,
                keywords=keywords,
                content=content,
                trigger_type=trigger_type,
            )
        except Exception:
            logger.error("add_keyword_trigger_failed", filename=filename, exc_info=True)
            raise

    async def remove_keyword_trigger(self, trigger_id: str) -> bool:
        """Delete a keyword trigger and invalidate cache. Returns True if deleted."""
        try:
            async with self._pool.acquire() as conn:
                result = await conn.execute(
                    "DELETE FROM keyword_triggers WHERE id = $1::uuid",
                    uuid.UUID(trigger_id),
                )
                deleted = result == "DELETE 1"
                if deleted:
                    self._trigger_cache_time = 0  # invalidate cache
                    logger.info("keyword_trigger_removed", trigger_id=trigger_id)
                return deleted
        except Exception:
            logger.error("remove_keyword_trigger_failed", trigger_id=trigger_id, exc_info=True)
            return False
