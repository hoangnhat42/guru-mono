"""API routes — chat streaming with LiteLLM native function calling.

Uses LiteLLM acompletion(stream=True) for real-time token streaming.
Tools are defined as OpenAI function-calling schema and executed via
GURU's async tools that proxy to backend-go.

Flow:
  Frontend → backend-go (SSE proxy) → ai-python (this file) →
    LiteLLM acompletion(stream=True) → stream tokens as SSE events →
    parse tool calls → execute via backend-go → loop
"""
import json
import logging
import asyncio
from typing import Optional

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from litellm import acompletion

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
    mode: str = "default"  # "default" or "ui"


async def _load_history(pool, container_id: str) -> list[dict]:
    if not pool:
        logger.warning(f"[history] No DB pool — history disabled for {container_id}")
        return []
    try:
        rows = await pool.fetch(
            "SELECT role, content FROM chat_messages WHERE container_id = $1 ORDER BY created_at DESC LIMIT $2",
            container_id, MAX_HISTORY,
        )
        history = [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]
        logger.info(f"[history] Loaded {len(history)} messages for {container_id}")
        return history
    except Exception as e:
        logger.error(f"[history] Failed to load history for {container_id}: {e}")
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
    """Main chat endpoint — real-time streaming with function calling.

    Uses LiteLLM acompletion(stream=True) for token-by-token streaming.
    LLM can call tools (write_file, read_file, etc.) via native function calling.
    Tool results are fed back for multi-turn agent loop.
    """
    agent_mgr = request.app.state.agent_mgr
    auth_token = _get_auth_token(request)
    container_id = chat_req.container_id
    cancel_event = asyncio.Event()
    stream_key = chat_req.session_id or container_id
    _active_streams[stream_key] = cancel_event

    async def generate():
        sse = SSEBridge()

        try:
            is_ui_mode = chat_req.mode == "ui"
            yield sse.status("thinking", "Analyzing your request...")

            # 1. Build system prompt with project context
            if is_ui_mode:
                system_prompt, file_count = await agent_mgr.build_ui_context(
                    container_id, auth_token
                )
            else:
                system_prompt, file_count = await agent_mgr.build_context(
                    container_id, auth_token, chat_req.message
                )

            # 2. Select model tier
            model_tier = agent_mgr.model_router.select(
                message=chat_req.message, file_count=file_count,
                ui_mode=is_ui_mode,
            )
            model_id = f"openrouter/{model_tier.model_id}"
            logger.info(f"[chat] Model: {model_id} for {container_id}")

            # 3. Load conversation history + add user message
            pool = request.app.state.db_pool
            history = await _load_history(pool, container_id)
            history.append({"role": "user", "content": chat_req.message})
            await _save_message(pool, container_id, "user", chat_req.message)

            # 4. Build messages array with system prompt
            messages = [
                {"role": "system", "content": system_prompt},
                *history[-MAX_HISTORY:],
            ]

            # 5. Get tool definitions from agent manager
            tools = agent_mgr.dispatcher.get_openai_tools()

            # 6. Agent loop: LLM → stream text / call tools → repeat
            retry_count = 0
            max_iterations = 15
            files_written = []
            full_content = ""

            for iteration in range(max_iterations):
                if cancel_event.is_set():
                    yield sse.status("cancelled", "Stream cancelled")
                    break

                # Escalate model on retry
                if retry_count > 0:
                    model_tier = agent_mgr.model_router.select(
                        message=chat_req.message,
                        file_count=file_count,
                        retry_count=retry_count,
                        ui_mode=is_ui_mode,
                    )
                    model_id = f"openrouter/{model_tier.model_id}"

                # Call LLM with streaming
                try:
                    response = await acompletion(
                        model=model_id,
                        messages=messages,
                        tools=tools if tools else None,
                        api_key=agent_mgr.api_key,
                        stream=True,
                        max_tokens=32000 if is_ui_mode else 16000,
                        temperature=0.1,
                    )
                except Exception as e:
                    logger.error(f"[chat] LLM error: {e}")
                    retry_count += 1
                    if retry_count >= 3:
                        yield sse.error(f"AI service error: {e}")
                        break
                    continue

                # Collect streamed response
                iter_content = ""
                tool_calls_data = {}  # id -> {name, arguments}

                async for chunk in response:
                    if cancel_event.is_set():
                        break

                    delta = chunk.choices[0].delta if chunk.choices else None
                    if not delta:
                        continue

                    # Stream text content token-by-token
                    if delta.content:
                        iter_content += delta.content
                        yield sse.assistant(delta.content)

                    # Collect tool calls (arrive in chunks)
                    if delta.tool_calls:
                        for tc in delta.tool_calls:
                            if tc.id:
                                tool_calls_data[tc.id] = {
                                    "name": tc.function.name or "",
                                    "arguments": tc.function.arguments or "",
                                }
                            else:
                                # Continuation chunk — append to last tool call
                                last_id = list(tool_calls_data.keys())[-1] if tool_calls_data else None
                                if last_id and tc.function and tc.function.arguments:
                                    tool_calls_data[last_id]["arguments"] += tc.function.arguments

                # No tool calls → agent finished with text response
                if not tool_calls_data:
                    full_content += iter_content
                    break

                # Execute tool calls
                assistant_msg = {
                    "role": "assistant",
                    "content": iter_content or None,
                    "tool_calls": [
                        {
                            "id": tc_id,
                            "type": "function",
                            "function": {
                                "name": tc_data["name"],
                                "arguments": tc_data["arguments"],
                            },
                        }
                        for tc_id, tc_data in tool_calls_data.items()
                    ],
                }
                messages.append(assistant_msg)
                full_content += iter_content

                for tc_id, tc_data in tool_calls_data.items():
                    tool_name = tc_data["name"]
                    try:
                        arguments = json.loads(tc_data["arguments"])
                    except json.JSONDecodeError:
                        arguments = {}

                    yield sse.status("executing", f"Running {tool_name}...")

                    # Execute tool via dispatcher → backend-go
                    result = await agent_mgr.dispatcher.execute(
                        tool_name=tool_name,
                        arguments=arguments,
                        container_id=container_id,
                        auth_token=auth_token,
                    )

                    # Emit tool-specific SSE events
                    if tool_name in ("write_file", "edit_file"):
                        fp = arguments.get("file_path", "")
                        files_written.append(fp)
                        action = "Writing" if tool_name == "write_file" else "Editing"
                        yield sse.status("writing", f"{action} {fp}")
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

                    # Add tool result to messages for next LLM call
                    messages.append({
                        "role": "tool",
                        "tool_call_id": tc_id,
                        "content": json.dumps(result),
                    })

                # Build recovery: batch check after all writes
                if files_written:
                    recovery = BuildRecovery(agent_mgr.backend_client)
                    build_error = await recovery.check_after_writes(
                        container_id, auth_token, files_written
                    )
                    if build_error:
                        logger.warning(f"[recovery] Build error: {build_error['error'][:200]}")
                        messages.append({
                            "role": "user",
                            "content": f"BUILD ERROR in {build_error['scope']}: {build_error['error']}\n\nPlease fix the code.",
                        })
                        retry_count += 1
                        yield sse.status("fixing", f"Fixing {build_error['scope']} build error...")
                    files_written.clear()

            # Persist full assistant response
            if full_content:
                await _save_message(pool, container_id, "assistant", full_content)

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
