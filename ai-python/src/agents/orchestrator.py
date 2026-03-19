"""Multi-agent orchestrator: runs PM -> Architect -> Engineer pipeline."""

from __future__ import annotations

import uuid
from typing import TYPE_CHECKING

import structlog

from src.agents.config import AgentConfig
from src.api.models import ChatRequest
from src.events.bus import ConversationEventBus
from src.events.types import (
    AssistantEventData,
    DoneEventData,
    ExecOutputEventData,
    RefreshPreviewEventData,
    StatusEventData,
)
from src.llm.client import OpenRouterClient
from src.prompts.context_builder import ContextBuilder
from src.tools.executor import ToolExecutor
from src.tools.models import ProcessedResponse
from src.tools.parser import parse_guru_tags
from src.tools.registry import ToolRegistry

if TYPE_CHECKING:
    from src.pipeline.phase_manager import PhaseManager
    from src.recovery.build_checker import BuildRecoveryService

logger = structlog.get_logger()


class AgentOrchestrator:
    """Runs a sequential multi-agent pipeline with per-agent status events.

    Each agent receives accumulated context from prior agents.
    Only the final agent's output is parsed for guru-tags and executed.
    A single ``done`` event is emitted after the last agent completes.
    """

    def __init__(
        self,
        client: OpenRouterClient,
        context_builder: ContextBuilder,
        tool_executor: ToolExecutor,
        tool_registry: ToolRegistry,
        build_recovery: BuildRecoveryService | None = None,
        phase_manager: PhaseManager | None = None,
    ) -> None:
        self._client = client
        self._context_builder = context_builder
        self._tool_executor = tool_executor
        self._tool_registry = tool_registry
        self._build_recovery = build_recovery
        self._phase_manager = phase_manager

    # Section delimiters used by context_builder
    _SECTION_DELIMITERS = [
        "--- CURRENT PHASE ---",
        "--- KNOWLEDGE BASE ---",
        "--- RAG KNOWLEDGE ---",
        "--- AGENT MEMORY ---",
        "--- PROJECT FILE TREE ---",
        "--- PROJECT FILE CONTENTS ---",
        "--- BACKEND STATUS ---",
    ]

    # Sections to KEEP per agent role (everything else is stripped)
    _AGENT_SECTIONS: dict[str, set[str]] = {
        "pm": {
            "--- CURRENT PHASE ---",
            "--- KNOWLEDGE BASE ---",
            "--- RAG KNOWLEDGE ---",
            "--- AGENT MEMORY ---",
        },
        "architect": {
            "--- CURRENT PHASE ---",
            "--- KNOWLEDGE BASE ---",
            "--- RAG KNOWLEDGE ---",
            "--- AGENT MEMORY ---",
            "--- PROJECT FILE TREE ---",
            "--- BACKEND STATUS ---",
        },
        # engineer gets full context (no filtering)
    }

    def _filter_context_for_agent(self, context: str, agent_name: str) -> str:
        """Filter system context to only include sections relevant to an agent role.

        PM: phase context + knowledge (no file tree/contents/backend status)
        Architect: + file tree + backend status (no file contents)
        Engineer: full context (no filtering)
        """
        allowed = self._AGENT_SECTIONS.get(agent_name)
        if allowed is None:
            # Engineer or unknown agent -- return full context
            return context

        # Split context on section delimiters and rebuild with only allowed sections
        parts: list[str] = []
        current_section: str | None = None
        current_lines: list[str] = []

        for line in context.split("\n"):
            stripped = line.strip()
            if stripped in self._SECTION_DELIMITERS:
                # Flush previous section
                if current_section is None or current_section in allowed:
                    parts.extend(current_lines)
                current_lines = [line]
                current_section = stripped
            else:
                current_lines.append(line)

        # Flush last section
        if current_section is None or current_section in allowed:
            parts.extend(current_lines)

        return "\n".join(parts)

    async def run_pipeline(
        self,
        agents: list[AgentConfig],
        bus: ConversationEventBus,
        request: ChatRequest,
        session_manager=None,
        condenser=None,
        auth_token: str = "",
    ) -> None:
        """Execute agents sequentially, accumulating context between handoffs.

        Args:
            agents: Ordered list of agent configs (e.g. [pm, architect, engineer]).
            bus: Event bus for SSE streaming.
            request: The incoming chat request.
            session_manager: Optional session manager (unused in multi-agent for now).
            condenser: Optional condenser (unused in multi-agent for now).
            auth_token: Auth token forwarded to backend-go calls.
        """
        try:
            # Build project context ONCE
            system_context = await self._context_builder.build_system_prompt(
                container_id=request.container_id,
                user_message=request.message,
                auth_token=auth_token,
            )

            # Accumulated context dict shared across agents
            accumulated: dict[str, str] = {
                "user_request": request.message,
                "project_context": system_context,
            }

            assistant_id = str(uuid.uuid4())
            last_response = ""
            last_agent_name = agents[-1].name if agents else ""

            for agent in agents:
                is_last = agent.name == last_agent_name

                # Emit agent status event
                await bus.emit(
                    "status",
                    StatusEventData(
                        status=f"agent_{agent.name}",
                        message=f"{agent.display_name} is working...",
                    ),
                )

                # Filter context per agent role (PM/architect get less, engineer gets all)
                accumulated["project_context"] = self._filter_context_for_agent(
                    system_context, agent.name
                )

                # Build per-agent messages using template placeholders
                # Use safe formatting: only inject keys that exist in the template
                format_kwargs = {**accumulated}
                try:
                    formatted_prompt = agent.system_prompt.format(**format_kwargs)
                except KeyError:
                    # If template has unknown placeholders, use as-is
                    formatted_prompt = agent.system_prompt

                messages = [
                    {"role": "system", "content": formatted_prompt},
                    {"role": "user", "content": request.message},
                ]

                # Stream from LLM with per-agent model override
                response_parts: list[str] = []
                async for token in self._client.stream_chat(
                    messages,
                    model=agent.model,
                    temperature=agent.temperature,
                ):
                    response_parts.append(token)
                    if agent.stream_to_client:
                        await bus.emit(
                            "assistant",
                            AssistantEventData(content=token),
                        )

                full_response = "".join(response_parts)
                accumulated[f"{agent.name}_output"] = full_response
                last_response = full_response

                logger.info(
                    "agent_completed",
                    agent=agent.name,
                    model=agent.model,
                    tokens=len(response_parts),
                )

                # Only parse guru-tags from the LAST agent
                if is_last:
                    # Quick check: skip expensive regex parsing if no guru tags present
                    has_guru_tags = "<guru-" in full_response or "<load_examples>" in full_response
                    if has_guru_tags:
                        processed = parse_guru_tags(full_response)
                    else:
                        processed = ProcessedResponse(cleaned_content=full_response)

                    if processed.has_commands:
                        await bus.emit(
                            "status",
                            StatusEventData(
                                status="building",
                                message="Applying changes...",
                            ),
                        )
                        exec_results = await self._tool_executor.execute_commands(
                            container_id=request.container_id,
                            commands=processed.commands,
                            auth_token=auth_token,
                        )
                        for result in exec_results:
                            await bus.emit(
                                "exec_output",
                                ExecOutputEventData(
                                    command=result.command,
                                    scope=result.scope,
                                    output=result.output,
                                    exit_code=result.exit_code,
                                    success=result.success,
                                ),
                            )
                        # Invalidate context cache
                        self._context_builder.invalidate(request.container_id)

                        # Signal frontend to refresh preview immediately
                        await bus.emit("refresh_preview", RefreshPreviewEventData(reason="files_changed"))

                    # Handle phase plan creation
                    if self._phase_manager is not None and processed.has_phase_plan:
                        await self._phase_manager.create_phases(
                            bus, request.container_id, processed.phase_plan, auth_token
                        )

                    # Handle phase transitions
                    if self._phase_manager is not None and processed.phase_transitions:
                        for transition in processed.phase_transitions:
                            await self._phase_manager.handle_transition(
                                bus, request.container_id, transition, auth_token
                            )

                    # Build recovery for backend file writes
                    if self._build_recovery is not None and processed.has_commands:
                        has_backend_writes = any(
                            cmd.type == "write"
                            and cmd.file_path.startswith("backend/")
                            for cmd in processed.commands
                        )
                        if has_backend_writes:
                            await bus.emit(
                                "status",
                                StatusEventData(
                                    status="building",
                                    message="Verifying build...",
                                ),
                            )
                            await self._build_recovery.attempt_recovery(
                                bus,
                                self._client,
                                request.container_id,
                                messages,
                                full_response,
                                auth_token,
                            )
                            self._context_builder.invalidate(request.container_id)

            # After all agents: emit ready + done
            await bus.emit(
                "status",
                StatusEventData(status="ready", message="Application is ready!"),
            )
            await bus.emit_done(
                DoneEventData(
                    id=assistant_id,
                    has_commands=processed.has_commands if agents else False,
                    commands=len(processed.commands) if agents else 0,
                )
            )

        except Exception as e:
            logger.error("orchestrator_pipeline_error", error=str(e), exc_info=True)
            await bus.emit_error(str(e))
