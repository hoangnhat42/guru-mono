"""API routes — chat streaming endpoint using OpenHands SDK agent loop.

OpenHands handles: agent loop, streaming, tool call parsing, condenser, stuck detection.
GURU adds: custom tools (-> backend-go), SSE bridge (-> frontend), build recovery, model routing.
"""
import json
import logging
import asyncio
from typing import Optional

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from openhands.sdk import Conversation, LocalWorkspace

from src.bridge.sse import SSEBridge
from src.bridge.recovery import BuildRecovery

logger = logging.getLogger(__name__)
router = APIRouter()

_active_streams: dict[str, asyncio.Event] = {}
MAX_HISTORY = 50


class ChatRequest(BaseModel):
    container_id: str
    message: str
    attachments: list[dict] = []
    session_id: Optional[str] = None
    pipeline: str = "single"


async def _load_history(pool, container_id: str) -> list[dict]:
    if not pool:
        return []
    try:
        rows = await pool.fetch(
            "SELECT role, content FROM chat_messages WHERE container_id = $1 ORDER BY created_at DESC LIMIT $2",
            container_id, MAX_HISTORY,
        )
        return [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]
    except Exception:
        return []


async def _save_message(pool, container_id: str, role: str, content: str):
    if not pool:
        return
    try:
        await pool.execute(
            "INSERT INTO chat_messages (container_id, role, content, created_at) VALUES ($1, $2, $3, NOW())",
            container_id, role, content,
        )
    except Exception as e:
        logger.warning(f"Failed to persist message: {e}")


def _get_auth_token(request: Request) -> str:
    auth = request.headers.get("Authorization", "")
    return auth[7:] if auth.startswith("Bearer ") else ""


@router.get("/health")
async def health():
    return {"status": "ok", "service": "guru-ai", "version": "2.0.0"}


@router.post("/api/chat/stream")
async def chat_stream(chat_req: ChatRequest, request: Request):
    """Main chat endpoint using OpenHands Conversation for agent loop."""
    agent_mgr = request.app.state.agent_mgr
    auth_token = _get_auth_token(request)
    container_id = chat_req.container_id
    cancel_event = asyncio.Event()
    _active_streams[chat_req.session_id or container_id] = cancel_event

    async def generate():
        sse = SSEBridge()
        recovery = BuildRecovery(agent_mgr.backend_client)
        files_written = []
        full_content = ""

        try:
            yield sse.status("thinking", "Analyzing your request...")

            # Build context + select model
            system_prompt, file_count = await agent_mgr.build_context(
                container_id, auth_token, chat_req.message
            )
            model_tier = agent_mgr.model_router.select(
                message=chat_req.message, file_count=file_count,
            )
            logger.info(f"[chat] Model: {model_tier.model_id} for {container_id}")

            # Persist user message
            pool = request.app.state.db_pool
            asyncio.create_task(_save_message(pool, container_id, "user", chat_req.message))

            # Create OpenHands Agent (injects container_id + auth_token into tool executors)
            oh_agent = agent_mgr.create_agent_for_request(
                model_id=model_tier.model_id,
                system_prompt=system_prompt,
                container_id=container_id,
                auth_token=auth_token,
            )

            # Load history + create Conversation
            history = await _load_history(pool, container_id)
            conversation = Conversation(
                agent=oh_agent,
                workspace=LocalWorkspace(working_dir=f"/tmp/guru-sessions/{container_id}"),
                max_iteration_per_run=20,
                stuck_detection=True,
            )

            conversation.send_message(chat_req.message)

            # Run agent loop — OpenHands handles LLM calls, tool parsing, condenser
            for event in conversation.run():
                if cancel_event.is_set():
                    yield sse.status("cancelled", "Stream cancelled")
                    break

                event_type = type(event).__name__

                if event_type == "MessageEvent":
                    full_content += event.content
                    yield sse.assistant(event.content)

                elif event_type == "ActionEvent":
                    tool_name = event.tool_name
                    arguments = event.arguments

                    yield sse.status("executing", f"Running {tool_name}...")

                    result = await agent_mgr.dispatcher.execute(
                        tool_name=tool_name, arguments=arguments,
                        container_id=container_id, auth_token=auth_token,
                    )
                    conversation.add_observation(result)

                    if tool_name in ("write_file", "edit_file"):
                        fp = arguments.get("file_path", "")
                        files_written.append(fp)
                        action = "writing" if tool_name == "write_file" else "editing"
                        yield sse.status(action, f"{action.title()} {fp}")
                        yield sse.refresh_preview()
                    elif tool_name == "exec_command":
                        yield sse.exec_output(
                            command=arguments.get("command", ""),
                            scope=arguments.get("scope", "frontend"),
                            output=result.get("stdout", "") + result.get("stderr", ""),
                            exit_code=result.get("exit_code", 0),
                            success=result.get("success", False),
                        )
                    elif tool_name == "complete_phase":
                        yield sse.phase_update(
                            action="complete",
                            key=arguments.get("phase_key"),
                            summary=arguments.get("summary"),
                        )

                elif event_type == "AgentErrorEvent":
                    yield sse.error(str(event.error))

                elif event_type == "CondensationSummaryEvent":
                    logger.info(f"[chat] Conversation condensed for {container_id}")

                # Build recovery after tool execution
                if files_written and event_type in ("MessageEvent", "ActionEvent"):
                    build_error = await recovery.check_after_writes(
                        container_id, auth_token, files_written
                    )
                    if build_error:
                        logger.warning(f"[recovery] Build error: {build_error['error'][:200]}")
                        conversation.send_message(
                            f"BUILD ERROR in {build_error['scope']}: {build_error['error']}\n\nPlease fix the code."
                        )
                        yield sse.status("fixing", f"Fixing {build_error['scope']} error...")
                    files_written.clear()

            if full_content:
                asyncio.create_task(_save_message(pool, container_id, "assistant", full_content))

            yield sse.done(chat_req.session_id)
            yield sse.done_marker()

        except Exception as e:
            logger.exception(f"[chat] Unhandled error: {e}")
            yield sse.error(str(e))
            yield sse.done_marker()
        finally:
            _active_streams.pop(chat_req.session_id or container_id, None)

    return StreamingResponse(
        generate(), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive", "X-Accel-Buffering": "no"},
    )
