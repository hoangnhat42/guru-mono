from contextlib import asynccontextmanager

import httpx
import structlog
from fastapi import FastAPI

from src.agents.config import build_agent_configs
from src.agents.orchestrator import AgentOrchestrator
from src.clients.backend_go import BackendGoClient
from src.config import get_settings
from src.db.pool import close_pool, create_pool
from src.llm.client import OpenRouterClient
from src.logging import setup_logging
from src.memory.condenser import Condenser
from src.memory.session import SessionManager
from src.memory.store import MessageStore
from src.pipeline.phase_manager import PhaseManager
from src.prompts.context_builder import ContextBuilder
from src.prompts.instruction_loader import InstructionLoader
from src.recovery.build_checker import BuildRecoveryService
from src.recovery.frontend_recovery import FrontendRecoveryService
from src.tools.executor import ToolExecutor
from src.tools.plugins.exec import ExecPlugin
from src.tools.plugins.filesystem import FilesystemPlugin
from src.tools.plugins.sandbox import SandboxPlugin
from src.tools.registry import ToolRegistry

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

    # Create backend-go HTTP client (separate from LLM client)
    backend_http = httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0))
    backend_client = BackendGoClient(backend_http, settings.backend_go_url)
    app.state.backend_client = backend_client

    # Create DB pool (needed before knowledge store and session manager)
    db_pool = await create_pool(settings.database_url)
    app.state.db_pool = db_pool

    # Create embedding client, knowledge store, and agent memory
    from src.knowledge.embedding import EmbeddingClient
    from src.knowledge.memory import AgentMemoryStore
    from src.knowledge.store import KnowledgeStore

    embedding_client = EmbeddingClient(
        api_key=settings.embedding_api_key or settings.openrouter_api_key,
        base_url=settings.embedding_base_url,
    )
    knowledge_store = KnowledgeStore(db_pool, embedding_client)
    await knowledge_store.ensure_tables()
    app.state.knowledge_store = knowledge_store
    app.state.embedding_client = embedding_client
    logger.info("knowledge_store_ready")

    # Create agent memory store
    memory_store = AgentMemoryStore(db_pool)
    await memory_store.ensure_table()
    app.state.memory_store = memory_store
    logger.info("agent_memory_store_ready")

    # Load instructions from mounted volume (with DB-backed triggers)
    instruction_loader = InstructionLoader(
        settings.instructions_path, knowledge_store=knowledge_store
    )

    # Create context builder (with RAG knowledge injection and agent memory)
    context_builder = ContextBuilder(
        backend_client, instruction_loader,
        knowledge_store=knowledge_store,
        memory_store=memory_store,
    )

    # Create tool executor
    tool_executor = ToolExecutor(backend_client)

    # Create build recovery and phase manager
    build_recovery = BuildRecoveryService(backend_client, tool_executor)
    frontend_recovery = FrontendRecoveryService(backend_client, tool_executor)
    phase_manager = PhaseManager(backend_client)

    # Create tool registry and register plugins
    tool_registry = ToolRegistry()
    tool_registry.register(FilesystemPlugin(tool_executor))
    tool_registry.register(ExecPlugin(tool_executor))
    tool_registry.register(SandboxPlugin(settings))

    # Build agent configs and orchestrator
    agent_configs = build_agent_configs(settings)
    orchestrator = AgentOrchestrator(
        client=llm_client,
        context_builder=context_builder,
        tool_executor=tool_executor,
        tool_registry=tool_registry,
        build_recovery=build_recovery,
        phase_manager=phase_manager,
    )

    app.state.backend_http = backend_http
    app.state.context_builder = context_builder
    app.state.tool_executor = tool_executor
    app.state.instruction_loader = instruction_loader
    app.state.build_recovery = build_recovery
    app.state.frontend_recovery = frontend_recovery
    app.state.phase_manager = phase_manager
    app.state.tool_registry = tool_registry
    app.state.agent_configs = agent_configs
    app.state.orchestrator = orchestrator
    logger.info("tool_executor_ready")
    logger.info("tool_registry_ready", plugins=tool_registry.list_all())
    logger.info("orchestrator_ready", agents=list(agent_configs.keys()))
    logger.info("build_recovery_and_phase_manager_ready")
    logger.info(
        "context_builder_ready",
        backend_go_url=settings.backend_go_url,
        instructions_path=settings.instructions_path,
        core_loaded=bool(instruction_loader.load_core_instructions()),
        examples=len(instruction_loader._examples),
        context=len(instruction_loader._context),
    )

    # Create session manager
    store = MessageStore(db_pool)
    session_manager = SessionManager(store, max_sessions=settings.max_sessions)
    app.state.session_manager = session_manager

    # Create condenser
    condenser = Condenser(
        llm_client=llm_client,
        condensation_model=settings.condensation_model or settings.openrouter_model,
        active_model=settings.openrouter_model,
    )
    app.state.condenser = condenser
    logger.info("session_manager_ready", max_sessions=settings.max_sessions)

    yield

    # Shutdown: await pending session persists before closing
    await session_manager.shutdown()
    logger.info("session_manager_shutdown")
    await embedding_client.close()
    logger.info("embedding_client_closed")
    await close_pool(db_pool)

    # Shutdown: close httpx clients
    await backend_http.aclose()
    logger.info("backend_http_client_closed")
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
