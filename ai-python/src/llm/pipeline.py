"""Chat pipeline: orchestrates status events, LLM streaming, guru-tag parsing, and tool execution."""

from __future__ import annotations

import json as json_mod
import uuid
from dataclasses import replace

import structlog

from src.api.models import ChatRequest
from src.clients.backend_go import BackendGoClient
from src.events.bus import ConversationEventBus
from src.events.types import AssistantEventData, DoneEventData, ExecOutputEventData, RefreshPreviewEventData, StatusEventData, UserEventData
from src.llm.client import OpenRouterClient
from src.memory.condenser import Condenser
from src.memory.session import SessionManager
from src.pipeline.phase_manager import PhaseManager
from src.prompts.context_builder import ContextBuilder
from src.prompts.instruction_loader import InstructionLoader
from src.recovery.build_checker import BuildRecoveryService
from src.recovery.frontend_recovery import FrontendRecoveryService
from src.tools.executor import ToolExecutor
from src.tools.models import ProcessedResponse
from src.tools.parser import parse_guru_tags, parse_load_examples
from src.tools.validator import ContainerContext, validate_commands

logger = structlog.get_logger()


async def run_chat_pipeline(
    request: ChatRequest,
    bus: ConversationEventBus,
    client: OpenRouterClient,
    context_builder: ContextBuilder,
    tool_executor: ToolExecutor,
    instruction_loader: InstructionLoader,
    session_manager: SessionManager | None = None,
    condenser: Condenser | None = None,
    build_recovery: BuildRecoveryService | None = None,
    frontend_recovery: FrontendRecoveryService | None = None,
    phase_manager: PhaseManager | None = None,
    auth_token: str = "",
    backend_client: BackendGoClient | None = None,
) -> None:
    """Chat pipeline: prompt -> context build -> stream -> tool calls -> guru-tags -> execute -> done.

    Full flow:
    1. Build context-aware system prompt
    2. Stream LLM response
    3. Process tool calls (load_examples follow-up) - BEFORE guru-tag parsing
    4. Parse guru-tags from combined response
    5. Execute commands via ToolExecutor
    6. Emit exec_output events and done
    """
    try:
        # 1. Status: analyzing
        await bus.emit("status", StatusEventData(status="analyzing", message="Analyzing your request..."))

        # 2. Echo user message
        user_id = str(uuid.uuid4())
        await bus.emit("user", UserEventData(
            id=user_id,
            content=request.message,
            attachments=[a.model_dump(by_alias=True) for a in request.attachments],
        ))

        # 3. Build context-aware system prompt
        system_prompt = await context_builder.build_system_prompt(
            container_id=request.container_id,
            user_message=request.message,
            auth_token=auth_token,
        )

        if session_manager is not None:
            session = await session_manager.get_or_create(request.container_id)
            # Add user message to session
            token_count = condenser.count_tokens(request.message) if condenser else 0
            await session_manager.add_message(session, "user", request.message, token_count)

            # Build messages with condensation
            if condenser is not None:
                system_tokens = condenser.count_tokens(system_prompt)
                history = await condenser.prepare_messages(session.messages, system_prompt_tokens=system_tokens)
            else:
                history = [{"role": m.role, "content": m.content} for m in session.messages]

            messages = [{"role": "system", "content": system_prompt}] + history
        else:
            # Fallback: no session manager (backward compat)
            messages = [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": request.message},
            ]

        # Inject attachments into prompt
        if request.attachments:
            content_blocks: list[dict] = [{"type": "text", "text": request.message}]
            doc_texts: list[str] = []
            for att in request.attachments:
                if att.type == "image":
                    content_blocks.append({
                        "type": "image_url",
                        "image_url": {"url": f"data:{att.mime_type};base64,{att.data}"},
                    })
                elif att.type == "document" and att.data:
                    # Decode document content (base64 text) and inject as context
                    import base64
                    try:
                        decoded = base64.b64decode(att.data).decode("utf-8", errors="replace")
                        doc_texts.append(f"### Attached file: {att.name}\n```\n{decoded[:50000]}\n```")
                    except Exception:
                        doc_texts.append(f"### Attached file: {att.name}\n[Could not decode file content]")
            # Prepend document content to the text block
            if doc_texts:
                doc_context = "\n\n".join(doc_texts)
                content_blocks[0]["text"] = f"{request.message}\n\n---\n**User attached files:**\n{doc_context}"
            # Replace last user message content with multimodal blocks
            for i in range(len(messages) - 1, -1, -1):
                if messages[i]["role"] == "user":
                    messages[i]["content"] = content_blocks
                    break

        # 4. Stream from OpenRouter
        full_response_parts: list[str] = []
        first_token = True
        assistant_id = str(uuid.uuid4())

        async for token in client.stream_chat(messages):
            if first_token:
                await bus.emit("status", StatusEventData(status="planning", message="AI is planning..."))
                first_token = False
            full_response_parts.append(token)
            await bus.emit("assistant", AssistantEventData(content=token))

        full_response = "".join(full_response_parts)

        # Persist assistant response to session
        if session_manager is not None:
            assistant_tokens = condenser.count_tokens(full_response) if condenser else 0
            await session_manager.add_message(session, "assistant", full_response, assistant_tokens)

        # 5. Process tool calls (load_examples) - BEFORE guru-tag parsing
        example_filenames = parse_load_examples(full_response)
        if example_filenames:
            example_content = instruction_loader.load_examples(example_filenames)
            if example_content:
                logger.info("load_examples_followup", filenames=example_filenames)
                # Build follow-up messages with example content
                followup_user_content = f"Here are the relevant examples:\n{example_content}\n\nNow implement the solution using these examples as reference."
                if session_manager is not None:
                    await session_manager.add_message(session, "user", followup_user_content)
                followup_messages = messages + [
                    {"role": "assistant", "content": full_response},
                    {"role": "user", "content": followup_user_content},
                ]
                # Stream follow-up LLM call
                followup_parts: list[str] = []
                async for token in client.stream_chat(followup_messages):
                    followup_parts.append(token)
                    await bus.emit("assistant", AssistantEventData(content=token))
                # Combine responses for guru-tag parsing
                full_response = full_response + "\n" + "".join(followup_parts)

        # 6. Parse guru-tags from combined response (skip expensive regex if no tags)
        has_guru_tags = "<guru-" in full_response or "<load_examples>" in full_response
        if has_guru_tags:
            processed = parse_guru_tags(full_response)
        else:
            processed = ProcessedResponse(cleaned_content=full_response)

        # 6a. Process IR if present (BA phase output)
        if processed.has_ir and backend_client is not None:
            from src.ir.parser import parse_ir_json
            from src.ir.store import IRStore

            ir, ir_errors = parse_ir_json(processed.ir_json)
            if ir is not None:
                ir_store = IRStore(backend_client)
                await ir_store.save_ir(request.container_id, ir, auth_token)
                await ir_store.generate_and_save_contracts(request.container_id, ir, auth_token)
                logger.info("ir_processed", container_id=request.container_id, entities=len(ir.entities))
            elif ir_errors:
                logger.warning("ir_parse_failed", container_id=request.container_id, errors=ir_errors)

        # 7. Validate and fix commands before execution
        if processed.has_commands:
            container_ctx = ContainerContext()
            if backend_client is not None:
                try:
                    file_tree = await backend_client.get_file_tree(
                        request.container_id, auth_token
                    )
                    if file_tree:
                        container_ctx.existing_files = _extract_file_paths(file_tree)
                    pkg_content = await backend_client.get_file_content(
                        request.container_id, "package.json", auth_token
                    )
                    if pkg_content:
                        try:
                            container_ctx.package_json = json_mod.loads(pkg_content)
                        except (json_mod.JSONDecodeError, TypeError):
                            pass
                except Exception:
                    logger.warning("validator_context_fetch_failed", exc_info=True)

            validation = validate_commands(processed.commands, container_ctx)
            processed = replace(processed, commands=validation.commands, has_commands=bool(validation.commands))

            await bus.emit("status", StatusEventData(status="building", message="Applying changes..."))

            exec_results = await tool_executor.execute_commands(
                container_id=request.container_id,
                commands=processed.commands,
                auth_token=auth_token,
            )

            # Stream exec_output events
            for result in exec_results:
                await bus.emit("exec_output", ExecOutputEventData(
                    command=result.command,
                    scope=result.scope,
                    output=result.output,
                    exit_code=result.exit_code,
                    success=result.success,
                ))

            # Invalidate context cache (files changed)
            context_builder.invalidate(request.container_id)

            # Signal frontend to refresh preview immediately
            await bus.emit("refresh_preview", RefreshPreviewEventData(reason="files_changed"))

        # 7-post. Fix export default on ALL page files in container
        if backend_client is not None and processed.has_commands:
            has_page_writes = any(
                cmd.type == "write" and "src/pages/" in cmd.file_path
                for cmd in processed.commands
            )
            if has_page_writes:
                await _fix_all_page_exports(backend_client, request.container_id, auth_token)

        # 7a. Handle phase plan creation
        if phase_manager is not None and processed.has_phase_plan:
            await phase_manager.create_phases(bus, request.container_id, processed.phase_plan, auth_token)

        # 7b. Handle phase transitions
        if phase_manager is not None and processed.phase_transitions:
            for transition in processed.phase_transitions:
                await phase_manager.handle_transition(bus, request.container_id, transition, auth_token)

        # 7c. Build recovery for backend file writes
        if build_recovery is not None and processed.has_commands:
            has_backend_writes = any(
                cmd.type == "write" and cmd.file_path.startswith("backend/")
                for cmd in processed.commands
            )
            if has_backend_writes:
                await bus.emit("status", StatusEventData(status="building", message="Verifying build..."))
                await build_recovery.attempt_recovery(
                    bus, client, request.container_id,
                    messages, full_response, auth_token,
                )
                # Invalidate context cache after recovery may have written more files
                context_builder.invalidate(request.container_id)

        # 7d. Frontend build recovery for TypeScript/JSX file writes
        if frontend_recovery is not None and processed.has_commands:
            _CODE_EXTS = (".ts", ".tsx", ".js", ".jsx")
            has_code_writes = any(
                cmd.type == "write"
                and not cmd.file_path.startswith("backend/")
                and cmd.file_path.endswith(_CODE_EXTS)
                for cmd in processed.commands
            )
            if has_code_writes:
                fe_build_result = await frontend_recovery.check_and_fix(
                    bus, client, request.container_id,
                    messages, full_response, auth_token,
                )
                if not fe_build_result.success:
                    logger.warning(
                        "frontend_build_degraded",
                        container_id=request.container_id,
                    )
                # Invalidate context cache after recovery may have written more files
                context_builder.invalidate(request.container_id)

        # 7e. Auto-wire unwired FE pages after backend generation
        if backend_client is not None and processed.has_commands:
            has_backend_write = any(
                cmd.type == "write" and cmd.file_path.startswith("backend/")
                for cmd in processed.commands
            )
            if has_backend_write:
                unwired = await _find_unwired_pages(backend_client, request.container_id, auth_token)
                if unwired:
                    logger.info("auto_wire_pages", container_id=request.container_id, pages=unwired)
                    await bus.emit("status", StatusEventData(
                        status="building", message="Đang kết nối các trang còn lại..."
                    ))
                    wire_prompt = (
                        f"Các trang sau chưa được kết nối API backend. "
                        f"Hãy rewrite từng trang để dùng useQuery/useMutation với api từ @/lib/api:\n\n"
                        + "\n".join(f"- {p}" for p in unwired)
                        + "\n\nMỗi trang phải: import api from '@/lib/api', "
                        "import {{ useQuery, useMutation, useQueryClient }} from '@tanstack/react-query', "
                        "dùng useQuery để fetch data, useMutation để create/update/delete. "
                        "Giữ nguyên UI, chỉ thay đổi data layer. "
                        "IMPORTANT: Use 'export default function' (NOT 'export function')."
                    )
                    wire_messages = messages + [
                        {"role": "assistant", "content": full_response},
                        {"role": "user", "content": wire_prompt},
                    ]
                    wire_parts: list[str] = []
                    async for token in client.stream_chat(wire_messages):
                        wire_parts.append(token)
                        await bus.emit("assistant", AssistantEventData(content=token))
                    wire_response = "".join(wire_parts)

                    # Parse and execute wire commands
                    if "<guru-write" in wire_response:
                        wire_processed = parse_guru_tags(wire_response)
                        if wire_processed.has_commands:
                            # Validate with fresh context
                            wire_ctx = ContainerContext()
                            try:
                                ft = await backend_client.get_file_tree(request.container_id, auth_token)
                                if ft:
                                    wire_ctx.existing_files = _extract_file_paths(ft)
                            except Exception:
                                pass
                            wire_validation = validate_commands(wire_processed.commands, wire_ctx)
                            await tool_executor.execute_commands(
                                request.container_id, wire_validation.commands, auth_token
                            )
                            context_builder.invalidate(request.container_id)
                            await bus.emit("refresh_preview", RefreshPreviewEventData(reason="files_changed"))
                            logger.info("auto_wire_complete", container_id=request.container_id,
                                        files=len(wire_processed.commands))

        # 8. Status: ready + done
        await bus.emit("status", StatusEventData(status="ready", message="Application is ready!"))
        await bus.emit_done(DoneEventData(
            id=assistant_id,
            has_commands=processed.has_commands,
            commands=len(processed.commands),
        ))

    except Exception as e:
        logger.error("chat_pipeline_error", error=str(e), exc_info=True)
        await bus.emit_error(str(e))


async def _fix_all_page_exports(
    backend_client: BackendGoClient, container_id: str, auth_token: str
) -> None:
    """Scan ALL src/pages/*.tsx files and fix missing 'export default'.

    This runs AFTER commands are executed, checking the actual container
    filesystem — catches pages that the validator missed (e.g., pages
    written by auto-wire or previous sessions).
    """
    from src.tools.validator import fix_export_default_in_content

    try:
        file_tree = await backend_client.get_file_tree(container_id, auth_token)
        if not file_tree:
            return

        all_paths = _extract_file_paths(file_tree)
        page_paths = [p for p in all_paths if "src/pages/" in p and p.endswith(".tsx")]

        for page_path in page_paths:
            content = await backend_client.get_file_content(container_id, page_path, auth_token)
            if not content:
                continue

            fixed = fix_export_default_in_content(content)
            if fixed != content:
                await backend_client.write_file(container_id, page_path, fixed, auth_token)
                logger.info("fixed_export_default", container_id=container_id, file=page_path)
    except Exception:
        logger.warning("fix_page_exports_failed", exc_info=True)


async def _find_unwired_pages(
    backend_client: BackendGoClient, container_id: str, auth_token: str
) -> list[str]:
    """Find page components that don't use useQuery/api calls (still local state only)."""
    unwired: list[str] = []
    try:
        file_tree = await backend_client.get_file_tree(container_id, auth_token)
        if not file_tree:
            return []

        page_paths = []
        all_paths = _extract_file_paths(file_tree)
        for p in all_paths:
            if "src/pages/" in p and p.endswith(".tsx"):
                page_paths.append(p)

        for page_path in page_paths:
            content = await backend_client.get_file_content(container_id, page_path, auth_token)
            if not content:
                continue
            # Check if page uses API calls
            has_api = "useQuery" in content or "api.get" in content or "api.post" in content
            if not has_api:
                unwired.append(page_path)
    except Exception:
        logger.warning("find_unwired_pages_failed", exc_info=True)

    return unwired


def _extract_file_paths(file_tree: dict | list | str) -> set[str]:
    """Extract flat file paths from the backend file tree response."""
    paths: set[str] = set()
    if isinstance(file_tree, str):
        for line in file_tree.strip().split("\n"):
            cleaned = line.strip()
            for ch in ("├── ", "└── ", "│   ", "│  ", "    "):
                cleaned = cleaned.replace(ch, "")
            cleaned = cleaned.strip()
            if cleaned and "." in cleaned:
                paths.add(cleaned)
    elif isinstance(file_tree, list):
        for item in file_tree:
            if isinstance(item, dict):
                if item.get("type") == "file":
                    paths.add(item.get("path", ""))
                if "children" in item:
                    paths.update(_extract_file_paths(item["children"]))
            elif isinstance(item, str):
                paths.add(item)
    elif isinstance(file_tree, dict):
        if file_tree.get("type") == "file":
            paths.add(file_tree.get("path", ""))
        for child in file_tree.get("children", []):
            paths.update(_extract_file_paths(child if isinstance(child, (dict, list)) else []))
    return {p for p in paths if p}
