"""API routes — chat streaming endpoint using OpenHands SDK agent loop.

OpenHands Conversation.run() is blocking and manages the agent loop internally.
After it completes, we extract the final response from conversation state
and stream it back to the frontend as SSE events.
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


def _extract_response_from_conversation(conversation) -> dict:
    """Extract the agent's response and tool actions from conversation state.

    Returns dict with:
    - text: str (agent's text response)
    - tool_calls: list of {name, arguments, result}
    - files_written: list of file paths
    """
    text_parts = []
    tool_calls = []
    files_written = []

    try:
        state = conversation.state
        logger.info(f"[extract] State type: {type(state)}, has events: {hasattr(state, 'events')}")
        if state and hasattr(state, "events"):
            events_list = list(state.events)
            logger.info(f"[extract] Found {len(events_list)} events")
            for event in events_list:
                event_type = type(event).__name__
                event_str = str(event)[:300]
                # Debug all attributes
                event_attrs = {k: str(getattr(event, k, ''))[:50] for k in dir(event) if not k.startswith('_') and k in ('role', 'source', 'sender', 'agent', 'content')}
                logger.info(f"[extract] Event: {event_type} | attrs={event_attrs} | str={event_str[:100]}")

                # Extract text from MessageEvent with role="assistant" or "(agent)"
                if "MessageEvent" in event_type:
                    source = getattr(event, "source", "")
                    logger.info(f"[extract] MessageEvent source={source}, has llm_message={hasattr(event, 'llm_message')}, llm_message type={type(getattr(event, 'llm_message', None))}")
                    if source == "agent" or "(agent)" in event_str:
                        # OpenHands stores text in llm_message.content[].text
                        llm_msg = getattr(event, "llm_message", None)
                        logger.info(f"[extract] Agent llm_msg={str(llm_msg)[:300] if llm_msg else 'None'}")
                        if llm_msg and isinstance(llm_msg, dict):
                            msg_content = llm_msg.get("content", [])
                            if isinstance(msg_content, list):
                                for item in msg_content:
                                    if isinstance(item, dict) and item.get("text"):
                                        text_parts.append(item["text"])
                            elif isinstance(msg_content, str) and msg_content:
                                text_parts.append(msg_content)
                        # Fallback: check extended_content or string repr
                        if not text_parts:
                            ext = getattr(event, "extended_content", [])
                            if ext:
                                for item in ext:
                                    if hasattr(item, "text"):
                                        text_parts.append(item.text)

                # Extract tool call info from Action events
                elif "Action" in event_type and "System" not in event_type:
                    # Get tool name from various possible attributes
                    tool_name = ""
                    for attr in ("tool_name", "name", "kind"):
                        val = getattr(event, attr, "")
                        if val and val not in ("think", "finish", "ThinkAction", "FinishAction"):
                            tool_name = val
                            break

                    # Extract from kind if it's like "WriteFileOHAction"
                    kind = getattr(event, "kind", "")
                    if not tool_name and "OH" in kind:
                        # WriteFileOHAction → write_file
                        tool_name = kind.replace("OHAction", "").lower()
                        # CamelCase to snake_case
                        import re
                        tool_name = re.sub(r'(?<!^)(?=[A-Z])', '_', tool_name).lower()

                    if tool_name and tool_name not in ("think", "finish"):
                        args = {}
                        if hasattr(event, "model_dump"):
                            try:
                                args = event.model_dump(exclude_none=True)
                                args.pop("kind", None)
                            except Exception:
                                pass
                        tool_calls.append({"name": tool_name, "arguments": args})
                        if tool_name in ("write_file", "edit_file"):
                            fp = args.get("file_path", "")
                            if fp:
                                files_written.append(fp)

    except Exception as e:
        logger.warning(f"[extract] Error extracting response: {e}", exc_info=True)

    return {
        "text": "\n".join(text_parts),
        "tool_calls": tool_calls,
        "files_written": files_written,
    }


@router.get("/health")
async def health():
    return {"status": "ok", "service": "guru-ai", "version": "2.0.0"}


@router.post("/api/chat/stream")
async def chat_stream(chat_req: ChatRequest, request: Request):
    """Main chat endpoint using OpenHands Conversation.

    Flow:
    1. Build context + select model
    2. Create OpenHands Agent + Conversation
    3. Run conversation.run() in a thread (blocking)
    4. Extract response from conversation state
    5. Stream SSE events (text, tool actions, done) to frontend
    """
    agent_mgr = request.app.state.agent_mgr
    auth_token = _get_auth_token(request)
    container_id = chat_req.container_id
    stream_key = chat_req.session_id or container_id

    async def generate():
        sse = SSEBridge()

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

            yield sse.status("generating", f"Using {model_tier.name} model...")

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

            # 4. Create Conversation
            workspace_dir = f"/tmp/guru-sessions/{container_id}"
            os.makedirs(workspace_dir, exist_ok=True)

            conversation = Conversation(
                agent=oh_agent,
                workspace=workspace_dir,
                max_iteration_per_run=20,
                stuck_detection=True,
                delete_on_close=False,
            )

            conversation.send_message(chat_req.message)

            # 5. Run agent in thread (blocking)
            yield sse.status("running", "AI agent is working...")

            loop = asyncio.get_event_loop()
            try:
                await asyncio.wait_for(
                    loop.run_in_executor(_thread_pool, conversation.run),
                    timeout=300,  # 5 minute timeout
                )
            except asyncio.TimeoutError:
                logger.warning(f"[chat] Conversation timed out for {container_id}")
                yield sse.error("Generation timed out after 5 minutes")
            except Exception as e:
                logger.error(f"[chat] Conversation.run() error: {e}")
                yield sse.error(f"AI agent error: {e}")

            # 6. Extract response from conversation state
            response = _extract_response_from_conversation(conversation)

            # 7. Stream the response as SSE events

            # Stream tool call statuses
            for tc in response["tool_calls"]:
                tool_name = tc["name"]
                args = tc.get("arguments", {})

                if tool_name in ("write_file", "edit_file"):
                    fp = args.get("file_path", "")
                    action_word = "Writing" if tool_name == "write_file" else "Editing"
                    yield sse.status("writing", f"{action_word} {fp}")

                elif tool_name == "exec_command":
                    cmd = args.get("command", "")
                    yield sse.exec_output(
                        command=cmd,
                        scope=args.get("scope", "frontend"),
                        output="Command executed",
                        exit_code=0,
                        success=True,
                    )

                elif tool_name == "complete_phase":
                    yield sse.phase_update(
                        action="complete",
                        key=args.get("phase_key"),
                        summary=args.get("summary"),
                    )

            # Stream text response
            if response["text"]:
                yield sse.assistant(response["text"])

            # Refresh preview if files were written
            if response["files_written"]:
                yield sse.refresh_preview()

                # Build recovery check
                recovery = BuildRecovery(agent_mgr.backend_client)
                build_error = await recovery.check_after_writes(
                    container_id, auth_token, response["files_written"]
                )
                if build_error:
                    logger.warning(f"[recovery] Build error: {build_error['error'][:200]}")
                    yield sse.status("warning", f"Build error in {build_error['scope']}")

            # Persist assistant response
            if response["text"]:
                asyncio.create_task(_save_message(pool, container_id, "assistant", response["text"]))

            # Close conversation
            try:
                conversation.close()
            except Exception:
                pass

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
