from enum import StrEnum
from typing import Any

from pydantic import BaseModel


class EventType(StrEnum):
    USER = "user"
    ASSISTANT = "assistant"
    STATUS = "status"
    EXEC_OUTPUT = "exec_output"
    PHASE_UPDATE = "phase_update"
    DONE = "done"
    ERROR = "error"


class StreamEvent(BaseModel):
    type: EventType
    data: Any
