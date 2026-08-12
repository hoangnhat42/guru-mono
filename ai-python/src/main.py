"""GURU AI Python Service — FastAPI application.

LiteLLM for multi-provider LLM access via OpenRouter.
Custom tools proxy to backend-go. Multi-model routing (Gemini Flash / Claude).
Real-time SSE streaming with native function calling.
"""
import os
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from src.agent.factory import create_agent_manager

logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("[startup] Initializing GURU AI service...")
    backend_url = os.getenv("BACKEND_GO_URL", "http://localhost:9933")
    logger.info(f"[startup] Backend-Go URL: {backend_url}")

    knowledge_store = None
    db_url = os.getenv("DATABASE_URL")
    pool = None
    if db_url:
        try:
            import asyncpg
            pool = await asyncpg.create_pool(db_url, min_size=1, max_size=5)
            # Ensure chat_messages table exists for LLM conversation history
            await pool.execute("""
                CREATE TABLE IF NOT EXISTS chat_messages (
                    id SERIAL PRIMARY KEY,
                    container_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TIMESTAMPTZ DEFAULT NOW()
                )
            """)
            await pool.execute("""
                CREATE INDEX IF NOT EXISTS idx_chat_messages_container
                ON chat_messages (container_id, created_at DESC)
            """)
            logger.info("[startup] DB pool created, chat_messages table ensured")
        except Exception as e:
            logger.error(f"[startup] DB pool creation failed: {e}")
            pool = None

        # Knowledge store is optional — failure must NOT kill the DB pool
        if pool:
            try:
                from src.knowledge.store import KnowledgeStore
                knowledge_store = KnowledgeStore(pool)
                await knowledge_store.initialize()
                logger.info("[startup] Knowledge store initialized")
            except Exception as e:
                logger.warning(f"[startup] Knowledge store unavailable (non-fatal): {e}")

    agent_mgr = create_agent_manager(backend_url=backend_url, knowledge_store=knowledge_store)
    logger.info("[startup] GURU agent manager created")

    app.state.agent_mgr = agent_mgr
    app.state.db_pool = pool
    logger.info("[startup] GURU AI service ready")
    yield

    logger.info("[shutdown] Cleaning up...")
    await agent_mgr.backend_client.close()
    if pool:
        await pool.close()
    logger.info("[shutdown] Done")


from src.api.routes import router
from src.api.pipeline_route import router as pipeline_router
from src.api.websocket import router as ws_router


def create_app() -> FastAPI:
    application = FastAPI(title="GURU AI Service", lifespan=lifespan)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    application.include_router(router)
    application.include_router(pipeline_router)
    application.include_router(ws_router)
    return application


app = create_app()
