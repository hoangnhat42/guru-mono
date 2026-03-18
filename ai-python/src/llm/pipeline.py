"""Chat pipeline: orchestrates status events, LLM streaming, and done/error events."""

import uuid

import structlog

from src.api.models import ChatRequest
from src.events.bus import ConversationEventBus
from src.events.types import AssistantEventData, DoneEventData, StatusEventData, UserEventData
from src.llm.client import OpenRouterClient

logger = structlog.get_logger()


async def run_chat_pipeline(
    request: ChatRequest,
    bus: ConversationEventBus,
    client: OpenRouterClient,
) -> None:
    """Phase 2 minimal pipeline: prompt -> stream -> done.

    No context building (Phase 4), no tool execution (Phase 5).
    """
    try:
        # 1. Status: analyzing
        await bus.emit("status", StatusEventData(status="analyzing", message="Analyzing your request..."))

        # 2. Echo user message
        user_id = str(uuid.uuid4())
        await bus.emit("user", UserEventData(
            id=user_id,
            content=request.message,
            attachments=[a.model_dump(by_alias=True) for a in request.attachments],
        ))

        # 3. Build simple messages (Phase 4 adds context building)
        messages = [
            {"role": "system", "content": "You are a helpful AI assistant."},
            {"role": "user", "content": request.message},
        ]

        # 4. Stream from OpenRouter
        full_response: list[str] = []
        first_token = True
        assistant_id = str(uuid.uuid4())

        async for token in client.stream_chat(messages):
            if first_token:
                await bus.emit("status", StatusEventData(status="planning", message="AI is planning..."))
                first_token = False
            full_response.append(token)
            await bus.emit("assistant", AssistantEventData(content=token))

        # 5. Status: ready + done
        await bus.emit("status", StatusEventData(status="ready", message="Application is ready!"))
        await bus.emit_done(DoneEventData(id=assistant_id, has_commands=False, commands=0))

    except Exception as e:
        logger.error("chat_pipeline_error", error=str(e), exc_info=True)
        await bus.emit_error(str(e))
