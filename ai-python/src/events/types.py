from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class EventType(StrEnum):
    USER = "user"
    ASSISTANT = "assistant"
    STATUS = "status"
    EXEC_OUTPUT = "exec_output"
    PHASE_UPDATE = "phase_update"
    REFRESH_PREVIEW = "refresh_preview"
    DONE = "done"
    ERROR = "error"


class StreamEvent(BaseModel):
    type: EventType
    data: Any


# --- Typed data models for each SSE event type ---


class StatusEventData(BaseModel):
    status: str
    message: str


class UserEventData(BaseModel):
    id: str
    content: str
    attachments: list[dict] = Field(default_factory=list)


class AssistantEventData(BaseModel):
    content: str


class ExecOutputEventData(BaseModel):
    command: str
    scope: str
    output: str
    exit_code: int = Field(serialization_alias="exitCode")
    success: bool

    model_config = {"populate_by_name": True}


class PhaseUpdateEventData(BaseModel):
    action: str
    key: str | None = None
    summary: str | None = None

    model_config = {"populate_by_name": True}


class RefreshPreviewEventData(BaseModel):
    reason: str = "files_changed"


class ErrorEventData(BaseModel):
    error: str


class DoneEventData(BaseModel):
    id: str
    has_commands: bool = Field(default=False, serialization_alias="hasCommands")
    commands: int = Field(default=0)

    model_config = {"populate_by_name": True}
