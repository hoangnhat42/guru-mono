from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI

from src.config import get_settings
from src.llm.client import OpenRouterClient
from src.logging import setup_logging

logger = structlog.get_logger()


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    setup_logging(json_logs=settings.json_logs, log_level=settings.log_level)

    # Create LLM client
    llm_client = OpenRouterClient(
        api_key=settings.openrouter_api_key,
        base_url=settings.openrouter_base_url,
        model=settings.openrouter_model,
        temperature=settings.ai_temperature,
        timeout=settings.llm_timeout,
        connect_timeout=settings.llm_connect_timeout,
    )
    app.state.llm_client = llm_client
    logger.info("llm_client_created", model=settings.openrouter_model)

    yield

    # Shutdown: close httpx client
    await llm_client.close()
    logger.info("llm_client_closed")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="GURU AI Service",
        version=settings.version,
        lifespan=lifespan,
    )
    from src.api.routes import router
    from src.api.websocket import router as ws_router
    app.include_router(router)
    app.include_router(ws_router)
    return app


app = create_app()
