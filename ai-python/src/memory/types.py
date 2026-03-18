from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


@dataclass
class ChatMessage:
    role: str  # "user", "assistant", "system"
    content: str
    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    token_count: int = 0
    timestamp: datetime = field(default_factory=_utcnow)


@dataclass
class ChatSession:
    container_id: str
    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    messages: list[ChatMessage] = field(default_factory=list)
    title: str = ""
    is_active: bool = True
    created_at: datetime = field(default_factory=_utcnow)
    updated_at: datetime = field(default_factory=_utcnow)
