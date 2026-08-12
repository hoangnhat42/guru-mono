"""Pipeline-based chat endpoint.

This is the new structured pipeline that replaces the old agent loop.
Route: POST /api/chat/pipeline

The old /api/chat/stream endpoint is preserved as fallback for tool-heavy
interactions (exec_command, add_dependency, etc.) that don't fit the
spec-driven pipeline.
"""
import asyncio
import json
import logging
from typing import Optional

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from src.pipeline.orchestrator import PipelineOrchestrator
from src.pipeline.ui_pipeline import UIPipeline
from src.pipeline.templates import list_templates, get_template

logger = logging.getLogger(__name__)
router = APIRouter()

_active_streams: dict[str, asyncio.Event] = {}
MAX_HISTORY = 50


class PipelineChatRequest(BaseModel):
    container_id: str
    message: str
    attachments: list[dict] = []
    session_id: Optional[str] = None
    ui_mode: bool = False


def _get_auth_token(request: Request) -> str:
    auth = request.headers.get("Authorization", "")
    return auth[7:] if auth.startswith("Bearer ") else ""


async def _load_history(pool, container_id: str) -> list[dict]:
    """Load conversation history from DB."""
    if not pool:
        return []
    try:
        rows = await pool.fetch(
            "SELECT role, content FROM chat_messages WHERE container_id = $1 ORDER BY created_at DESC LIMIT $2",
            container_id, MAX_HISTORY,
        )
        return [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]
    except Exception as e:
        logger.error(f"[history] Failed: {e}")
        return []


async def _save_message(pool, container_id: str, role: str, content: str):
    """Persist a message to DB."""
    if not pool:
        return
    try:
        await pool.execute(
            "INSERT INTO chat_messages (container_id, role, content, created_at) VALUES ($1, $2, $3, NOW())",
            container_id, role, content,
        )
    except Exception as e:
        logger.warning(f"[history] Save failed: {e}")


async def _load_current_spec(backend_client, container_id: str, auth_token: str) -> Optional[dict]:
    """Load current spec from backend-go."""
    try:
        async with backend_client.create_client() as http:
            resp = await http.get(
                f"/containers/{container_id}/spec",
                headers=backend_client._headers(auth_token),
            )
            if resp.status_code == 200:
                data = resp.json()
                return data.get("spec")
    except Exception as e:
        logger.warning(f"[spec] Failed to load: {e}")
    return None


@router.post("/api/chat/pipeline")
async def chat_pipeline(chat_req: PipelineChatRequest, request: Request):
    """Pipeline-based chat endpoint with structured spec-driven generation.

    Flow:
      1. Load current spec + history
      2. Classify intent
      3. Route to appropriate handler (new_project, confirm, edit, question)
      4. Stream SSE events back to frontend
    """
    agent_mgr = request.app.state.agent_mgr
    auth_token = _get_auth_token(request)
    container_id = chat_req.container_id
    cancel_event = asyncio.Event()
    stream_key = chat_req.session_id or container_id
    _active_streams[stream_key] = cancel_event

    async def generate():
        try:
            pool = request.app.state.db_pool

            # Load state
            history = await _load_history(pool, container_id)
            current_spec = await _load_current_spec(
                agent_mgr.backend_client, container_id, auth_token,
            )

            # Check if spec was created in UI Mode (for confirmation turns)
            if not chat_req.ui_mode and current_spec:
                if isinstance(current_spec, dict) and current_spec.get("_ui_mode"):
                    chat_req.ui_mode = True

            # Save user message
            await _save_message(pool, container_id, "user", chat_req.message)

            # Create orchestrator — UI Mode or standard
            if chat_req.ui_mode:
                orchestrator = UIPipeline(
                    backend_client=agent_mgr.backend_client,
                    api_key=agent_mgr.api_key,
                    fast_model=agent_mgr.model_router.fast.model_id,
                    default_model=agent_mgr.model_router.default.model_id,
                    premium_model=agent_mgr.model_router.premium.model_id,
                )
            else:
                orchestrator = PipelineOrchestrator(
                    backend_client=agent_mgr.backend_client,
                    api_key=agent_mgr.api_key,
                    fast_model=agent_mgr.model_router.fast.model_id,
                    default_model=agent_mgr.model_router.default.model_id,
                    premium_model=agent_mgr.model_router.premium.model_id,
                )

            # Collect assistant content for persistence
            assistant_content = ""

            # Run pipeline
            async for event in orchestrator.run(
                container_id=container_id,
                auth_token=auth_token,
                message=chat_req.message,
                current_spec_json=current_spec,
                history=history,
                cancel_event=cancel_event,
            ):
                yield event

                # Extract text content for persistence
                if '"type": "assistant"' in event:
                    try:
                        payload = json.loads(event.replace("data: ", "").strip())
                        if payload.get("type") == "assistant":
                            assistant_content += payload.get("data", {}).get("content", "")
                    except (json.JSONDecodeError, AttributeError):
                        pass

            # Save assistant response
            if assistant_content:
                await _save_message(pool, container_id, "assistant", assistant_content)

        except Exception as e:
            logger.exception(f"[pipeline] Unhandled error: {e}")
            from src.bridge.sse import SSEBridge
            sse = SSEBridge()
            yield sse.error(str(e))
            yield sse.done_marker()
        finally:
            _active_streams.pop(stream_key, None)

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/api/ai/templates")
async def get_templates():
    """Return available app spec templates.

    Returns a list of pre-built templates (todo, blog, crm, ecommerce) that
    can be used to start a new project without LLM spec generation.
    """
    return {"templates": list_templates()}


@router.get("/api/ai/templates/{slug}")
async def get_template_by_slug(slug: str):
    """Return the full spec for a specific template slug."""
    spec = get_template(slug)
    if spec is None:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail=f"Template '{slug}' not found")
    return {"slug": slug, "spec": spec}
