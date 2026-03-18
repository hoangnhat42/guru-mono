"""Chat pipeline: orchestrates status events, LLM streaming, guru-tag parsing, and tool execution."""

import uuid

import structlog

from src.api.models import ChatRequest
from src.events.bus import ConversationEventBus
from src.events.types import AssistantEventData, DoneEventData, ExecOutputEventData, StatusEventData, UserEventData
from src.llm.client import OpenRouterClient
from src.prompts.context_builder import ContextBuilder
from src.prompts.instruction_loader import InstructionLoader
from src.tools.executor import ToolExecutor
from src.tools.parser import parse_guru_tags, parse_load_examples

logger = structlog.get_logger()


async def run_chat_pipeline(
    request: ChatRequest,
    bus: ConversationEventBus,
    client: OpenRouterClient,
    context_builder: ContextBuilder,
    tool_executor: ToolExecutor,
    instruction_loader: InstructionLoader,
    auth_token: str = "",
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

        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": request.message},
        ]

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

        # 5. Process tool calls (load_examples) - BEFORE guru-tag parsing
        example_filenames = parse_load_examples(full_response)
        if example_filenames:
            example_content = instruction_loader.load_examples(example_filenames)
            if example_content:
                logger.info("load_examples_followup", filenames=example_filenames)
                # Build follow-up messages with example content
                followup_messages = messages + [
                    {"role": "assistant", "content": full_response},
                    {"role": "user", "content": f"Here are the relevant examples:\n{example_content}\n\nNow implement the solution using these examples as reference."},
                ]
                # Stream follow-up LLM call
                followup_parts: list[str] = []
                async for token in client.stream_chat(followup_messages):
                    followup_parts.append(token)
                    await bus.emit("assistant", AssistantEventData(content=token))
                # Combine responses for guru-tag parsing
                full_response = full_response + "\n" + "".join(followup_parts)

        # 6. Parse guru-tags from combined response
        processed = parse_guru_tags(full_response)

        # 7. Execute commands if any
        if processed.has_commands:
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
