from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str


class Attachment(BaseModel):
    type: str
    data: str
    name: str
    mime_type: str = Field(alias="mimeType")
    size: int

    model_config = {"populate_by_name": True}


class ChatRequest(BaseModel):
    container_id: str
    message: str
    attachments: list[Attachment] = []
    session_id: str | None = None
    pipeline: str = "single"

    model_config = {"populate_by_name": True}
