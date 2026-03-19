import asyncio
import json
from collections.abc import Awaitable, Callable

from fastapi import APIRouter, Request
from sse_starlette.sse import EventSourceResponse

from src.api.models import ChatRequest, HealthResponse
from src.config import get_settings
from src.events.bus import ConversationEventBus
from src.llm.pipeline import run_chat_pipeline

router = APIRouter()


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    settings = get_settings()
    return HealthResponse(
        status="ok",
        service=settings.service_name,
        version=settings.version,
    )


@router.post("/api/chat/stream")
async def chat_stream(request: Request, body: ChatRequest):
    llm_client = request.app.state.llm_client
    context_builder = request.app.state.context_builder
    tool_executor = request.app.state.tool_executor
    instruction_loader = request.app.state.instruction_loader
    session_manager = request.app.state.session_manager
    condenser = request.app.state.condenser
    build_recovery = request.app.state.build_recovery
    frontend_recovery = request.app.state.frontend_recovery
    phase_manager = request.app.state.phase_manager
    orchestrator = request.app.state.orchestrator
    agent_configs = request.app.state.agent_configs
    backend_client = request.app.state.backend_client

    # Forward auth token for backend-go calls
    auth_header = request.headers.get("authorization", "")
    auth_token = auth_header.removeprefix("Bearer ").strip() if auth_header else ""

    def _build_single_pipeline(bus: ConversationEventBus) -> Awaitable:
        return run_chat_pipeline(
            body, bus, llm_client, context_builder, tool_executor, instruction_loader,
            session_manager=session_manager, condenser=condenser,
            build_recovery=build_recovery, frontend_recovery=frontend_recovery,
            phase_manager=phase_manager,
            auth_token=auth_token,
            backend_client=backend_client,
        )

    def _build_multi_pipeline(bus: ConversationEventBus) -> Awaitable:
        return orchestrator.run_pipeline(
            agents=[agent_configs["pm"], agent_configs["architect"], agent_configs["engineer"]],
            bus=bus,
            request=body,
            session_manager=session_manager,
            condenser=condenser,
            auth_token=auth_token,
        )

    # Select pipeline based on request
    pipeline_factory: Callable[[ConversationEventBus], Awaitable]
    if body.pipeline == "multi":
        pipeline_factory = _build_multi_pipeline
    else:
        pipeline_factory = _build_single_pipeline

    async def event_generator():
        bus = ConversationEventBus()
        task = asyncio.create_task(pipeline_factory(bus))

        disconnected = False
        try:
            async for event in bus.stream():
                if await request.is_disconnected():
                    task.cancel()
                    disconnected = True
                    break
                yield {"data": json.dumps(event)}
            if not disconnected:
                yield {"data": "[DONE]"}
        except asyncio.CancelledError:
            task.cancel()
        finally:
            if not task.done():
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass

    return EventSourceResponse(event_generator(), ping=10)
