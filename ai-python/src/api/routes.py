"""API routes — chat streaming endpoint using OpenHands SDK agent loop.

OpenHands handles: agent loop, tool call parsing, condenser, stuck detection.
GURU adds: custom tools (-> backend-go), SSE bridge (-> frontend), build recovery, model routing.

OpenHands Conversation.run() is blocking and uses callbacks for events.
We run it in a thread and bridge events to an asyncio.Queue for SSE streaming.
"""
import json
import logging
import asyncio
import os
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from openhands.sdk import Conversation

from src.bridge.sse import SSEBridge
from src.bridge.recovery import BuildRecovery

logger = logging.getLogger(__name__)
router = APIRouter()

_active_streams: dict[str, asyncio.Event] = {}
_thread_pool = ThreadPoolExecutor(max_workers=4)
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
    """Main chat endpoint using OpenHands Conversation.

    OpenHands Conversation.run() is blocking and uses callbacks for events.
    We run it in a ThreadPoolExecutor and bridge events to an asyncio.Queue
    for async SSE streaming to the frontend.
    """
    agent_mgr = request.app.state.agent_mgr
    auth_token = _get_auth_token(request)
    container_id = chat_req.container_id
    cancel_event = asyncio.Event()
    stream_key = chat_req.session_id or container_id
    _active_streams[stream_key] = cancel_event

    async def generate():
        sse = SSEBridge()
        event_queue: asyncio.Queue = asyncio.Queue()
        loop = asyncio.get_event_loop()

        try:
            yield sse.status("thinking", "Analyzing your request...")

            # 1. Build context + select model
            system_prompt, file_count = await agent_mgr.build_context(
                container_id, auth_token, chat_req.message
            )
            model_tier = agent_mgr.model_router.select(
                message=chat_req.message, file_count=file_count,
            )
            logger.info(f"[chat] Model: {model_tier.model_id} for {container_id}")

            # 2. Persist user message
            pool = request.app.state.db_pool
            asyncio.create_task(_save_message(pool, container_id, "user", chat_req.message))

            # 3. Create OpenHands Agent
            oh_agent = agent_mgr.create_agent_for_request(
                model_id=model_tier.model_id,
                system_prompt=system_prompt,
                container_id=container_id,
                auth_token=auth_token,
            )

            # 4. Event callback — pushes events to the async queue
            def on_event(event):
                """Called by OpenHands in the thread running conversation.run()."""
                loop.call_soon_threadsafe(event_queue.put_nowait, event)

            # Token streaming callback
            def on_token(chunk):
                """Called for each streamed token from the LLM."""
                try:
                    delta = chunk.choices[0].delta if chunk.choices else None
                    if delta and delta.content:
                        loop.call_soon_threadsafe(
                            event_queue.put_nowait,
                            {"type": "token", "content": delta.content}
                        )
                except Exception:
                    pass

            # 5. Create Conversation with callbacks
            workspace_dir = f"/tmp/guru-sessions/{container_id}"
            os.makedirs(workspace_dir, exist_ok=True)

            conversation = Conversation(
                agent=oh_agent,
                workspace=workspace_dir,
                callbacks=[on_event],
                token_callbacks=[on_token],
                max_iteration_per_run=20,
                stuck_detection=True,
                delete_on_close=False,
            )

            conversation.send_message(chat_req.message)

            # 6. Run conversation.run() in a thread (it's blocking)
            run_future = loop.run_in_executor(_thread_pool, conversation.run)

            # 7. Stream events from the queue while conversation runs
            full_content = ""
            files_written = []
            recovery = BuildRecovery(agent_mgr.backend_client)

            while True:
                if cancel_event.is_set():
                    yield sse.status("cancelled", "Stream cancelled")
                    break

                # Check if conversation.run() has finished
                if run_future.done():
                    # Drain remaining events
                    while not event_queue.empty():
                        event = event_queue.get_nowait()
                        sse_data = _process_event(event, sse, files_written)
                        if sse_data:
                            if isinstance(sse_data, dict) and sse_data.get("content"):
                                full_content += sse_data["content"]
                            yield sse_data.get("sse", "") if isinstance(sse_data, dict) else sse_data
                    break

                # Wait for events with timeout (allows checking cancel + run_future)
                try:
                    event = await asyncio.wait_for(event_queue.get(), timeout=1.0)
                    result = _process_event(event, sse, files_written)
                    if result:
                        if isinstance(result, dict):
                            if result.get("content"):
                                full_content += result["content"]
                            yield result.get("sse", "")
                        else:
                            yield result
                except asyncio.TimeoutError:
                    # No event yet, keep waiting
                    continue

            # Build recovery check at the end
            if files_written:
                build_error = await recovery.check_after_writes(
                    container_id, auth_token, files_written
                )
                if build_error:
                    logger.warning(f"[recovery] Build error: {build_error['error'][:200]}")
                    yield sse.status("error", f"Build error in {build_error['scope']}")

            # Check for errors from run()
            if run_future.done():
                try:
                    run_future.result()  # raises if conversation.run() threw
                except Exception as e:
                    logger.error(f"[chat] Conversation run error: {e}")
                    yield sse.error(str(e))

            # Persist assistant response
            if full_content:
                asyncio.create_task(_save_message(pool, container_id, "assistant", full_content))

            yield sse.done(chat_req.session_id)
            yield sse.done_marker()

        except Exception as e:
            logger.exception(f"[chat] Unhandled error: {e}")
            yield sse.error(str(e))
            yield sse.done_marker()
        finally:
            _active_streams.pop(stream_key, None)

    return StreamingResponse(
        generate(), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive", "X-Accel-Buffering": "no"},
    )


def _process_event(event, sse: SSEBridge, files_written: list) -> str | dict | None:
    """Convert an OpenHands event or token dict to SSE output.

    Returns:
    - str: SSE formatted string to yield
    - dict: {"sse": str, "content": str} for text content (to track full_content)
    - None: skip this event
    """
    # Token streaming (from on_token callback)
    if isinstance(event, dict) and event.get("type") == "token":
        content = event["content"]
        return {"sse": sse.assistant(content), "content": content}

    # OpenHands Event objects
    event_type = type(event).__name__

    if event_type == "MessageEvent":
        content = ""
        if hasattr(event, "content"):
            if isinstance(event.content, list):
                # content might be list of TextContent
                for item in event.content:
                    if hasattr(item, "text"):
                        content += item.text
            elif isinstance(event.content, str):
                content = event.content
        if content:
            return {"sse": sse.assistant(content), "content": content}

    elif "Action" in event_type:
        # Tool call events — extract tool info
        tool_name = getattr(event, "tool_name", "") or getattr(event, "name", "")
        if not tool_name and hasattr(event, "tool_calls"):
            # Might be wrapped differently
            pass
        if tool_name:
            if tool_name in ("write_file", "edit_file"):
                args = getattr(event, "arguments", {}) or {}
                fp = args.get("file_path", "")
                files_written.append(fp)
                action_word = "Writing" if tool_name == "write_file" else "Editing"
                return sse.status("writing", f"{action_word} {fp}") + sse.refresh_preview()
            elif tool_name == "exec_command":
                return sse.status("executing", f"Running command...")
            elif tool_name == "complete_phase":
                args = getattr(event, "arguments", {}) or {}
                return sse.phase_update("complete", key=args.get("phase_key"), summary=args.get("summary"))
            else:
                return sse.status("executing", f"Running {tool_name}...")

    elif "Observation" in event_type:
        # Tool results — check for exec output
        content = getattr(event, "content", "")
        if "exit_code" in content.lower() or "stdout" in content.lower():
            return sse.status("done", "Command completed")

    elif "Error" in event_type:
        error = getattr(event, "error", "") or getattr(event, "message", "") or str(event)
        return sse.error(str(error))

    elif "Condensation" in event_type:
        logger.info("[chat] Conversation condensed")

    return None
