from pydantic import BaseModel


class OpenRouterMessage(BaseModel):
    role: str  # "system" | "user" | "assistant"
    content: str


class OpenRouterRequest(BaseModel):
    model: str
    messages: list[OpenRouterMessage]
    stream: bool = True
    temperature: float = 1.0


class OpenRouterStreamDelta(BaseModel):
    content: str = ""


class OpenRouterStreamChoice(BaseModel):
    delta: OpenRouterStreamDelta
    finish_reason: str | None = None


class OpenRouterStreamChunk(BaseModel):
    choices: list[OpenRouterStreamChoice]
