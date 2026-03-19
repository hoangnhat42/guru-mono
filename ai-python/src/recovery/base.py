"""Shared base class for build recovery (frontend + backend)."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

import structlog

from src.clients.backend_go import BackendGoClient
from src.events.bus import ConversationEventBus
from src.events.types import AssistantEventData, StatusEventData
from src.llm.client import OpenRouterClient
from src.tools.executor import ToolExecutor
from src.tools.parser import parse_guru_tags

logger = structlog.get_logger()


@dataclass
class BuildError:
    """A structured build error."""
    file_path: str = ""
    line: int = 0
    column: int = 0
    message: str = ""
    raw: str = ""


@dataclass
class BuildResult:
    """Result of a build check."""
    success: bool = False
    errors: list[BuildError] = field(default_factory=list)
    raw_output: str = ""
    affected_files: list[str] = field(default_factory=list)


class BuildRecoveryBase:
    """Base class for build recovery with shared retry logic."""

    MAX_RETRIES: int = 3

    def __init__(
        self, backend_client: BackendGoClient, tool_executor: ToolExecutor
    ) -> None:
        self._backend = backend_client
        self._executor = tool_executor
        self._error_cache: dict[str, list[str]] = {}

    async def run_build(
        self, container_id: str, command: str, scope: str, auth_token: str
    ) -> BuildResult:
        """Execute a build command and return structured result."""
        result = await self._backend.exec_command(
            container_id, command, scope, auth_token
        )
        exit_code = result.get("exitCode", -1)
        output = result.get("output", "")

        if exit_code == 0:
            return BuildResult(success=True, raw_output=output)

        errors = self.parse_errors(output)
        affected = list({e.file_path for e in errors if e.file_path})

        return BuildResult(
            success=False,
            errors=errors,
            raw_output=output,
            affected_files=affected,
        )

    def parse_errors(self, output: str) -> list[BuildError]:
        """Parse build output into structured errors. Override in subclasses."""
        return [BuildError(raw=output, message=output)]

    async def attempt_fix(
        self,
        bus: ConversationEventBus,
        client: OpenRouterClient,
        container_id: str,
        messages: list[dict],
        last_response: str,
        auth_token: str,
        build_result: BuildResult,
        attempt: int = 0,
    ) -> bool:
        """Send errors to LLM, apply fix, return True if fixed."""
        error_text = "\n".join(
            f"- {e.file_path}({e.line},{e.column}): {e.message}" if e.file_path
            else f"- {e.raw[:200]}"
            for e in build_result.errors
        )

        # Read affected files for context
        file_context_parts: list[str] = []
        for fpath in build_result.affected_files[:5]:
            content = await self._backend.get_file_content(
                container_id, fpath, auth_token
            )
            if content:
                file_context_parts.append(f"### {fpath}\n```\n{content[:3000]}\n```")

        file_context = "\n\n".join(file_context_parts) if file_context_parts else "(no files read)"

        # Include cached previous errors
        cached = self._error_cache.get(container_id, [])
        prev_errors = ""
        if len(cached) > 1:
            prev_errors = (
                "\n\nPrevious errors already attempted:\n"
                + "\n---\n".join(cached[:-1])
                + "\n\nDo NOT repeat the same fixes."
            )

        fix_prompt = (
            f"Build failed. Fix ONLY these errors using guru-write tags.\n\n"
            f"ERRORS:\n{error_text}\n\n"
            f"RELEVANT FILES:\n{file_context}"
            f"{prev_errors}\n\n"
            f"RULES:\n"
            f"- Fix ONLY the listed errors. Do NOT change anything else.\n"
            f"- Do NOT add new dependencies.\n"
            f"- Use guru-write tags with complete file contents."
        )

        recovery_messages = messages + [
            {"role": "assistant", "content": last_response},
            {"role": "user", "content": fix_prompt},
        ]

        fix_parts: list[str] = []
        async for token in client.stream_chat(recovery_messages):
            fix_parts.append(token)
            await bus.emit("assistant", AssistantEventData(content=token))
        fix_response = "".join(fix_parts)

        fix_processed = parse_guru_tags(fix_response)
        if fix_processed.has_commands:
            await self._executor.execute_commands(
                container_id, fix_processed.commands, auth_token
            )
            return True

        return False
