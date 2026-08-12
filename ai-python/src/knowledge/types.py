from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


@dataclass
class KnowledgeDoc:
    """A knowledge base document before chunking."""

    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    title: str = ""
    content: str = ""
    source: str = ""  # e.g. "manual", "auto-extracted"
    created_at: datetime = field(default_factory=_utcnow)
    updated_at: datetime = field(default_factory=_utcnow)


@dataclass
class DocChunk:
    """A chunk of a knowledge document with its embedding."""

    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    doc_id: str = ""
    content: str = ""
    chunk_index: int = 0
    embedding: list[float] = field(default_factory=list)
    created_at: datetime = field(default_factory=_utcnow)


@dataclass
class KeywordTrigger:
    """A DB-backed keyword trigger for dynamic context loading."""

    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    filename: str = ""  # virtual filename for the trigger
    keywords: list[str] = field(default_factory=list)
    content: str = ""  # content to inject when matched
    trigger_type: str = "context"  # "context" or "example"
    is_active: bool = True
    created_at: datetime = field(default_factory=_utcnow)


@dataclass
class SimilarChunk:
    """A search result from similarity search."""

    chunk: DocChunk = field(default_factory=DocChunk)
    similarity: float = 0.0
