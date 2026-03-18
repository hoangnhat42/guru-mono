from contextlib import asynccontextmanager

from fastapi import FastAPI

from src.config import get_settings
from src.logging import setup_logging


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    setup_logging(json_logs=settings.json_logs, log_level=settings.log_level)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="GURU AI Service",
        version=settings.version,
        lifespan=lifespan,
    )
    from src.api.routes import router
    app.include_router(router)
    return app


app = create_app()
