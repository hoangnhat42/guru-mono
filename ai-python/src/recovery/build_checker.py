"""Build recovery service -- detects compile failures and retries with LLM fix."""

from __future__ import annotations

import asyncio

import structlog

from src.clients.backend_go import BackendGoClient
from src.events.bus import ConversationEventBus
from src.events.types import AssistantEventData, StatusEventData
from src.llm.client import OpenRouterClient
from src.tools.executor import ToolExecutor
from src.tools.parser import parse_guru_tags

logger = structlog.get_logger()


class BuildRecoveryService:
    """Check Go build output and retry with LLM-generated fixes.

    On build failure the service sends the error output to the LLM,
    streams the fix response, parses guru-write tags, executes them,
    and re-checks the build.  Gives up after MAX_RETRIES attempts.
    """

    MAX_RETRIES = 2

    def __init__(
        self, backend_client: BackendGoClient, tool_executor: ToolExecutor
    ) -> None:
        self._backend = backend_client
        self._executor = tool_executor
        self._error_cache: dict[str, list[str]] = {}  # container_id -> last N errors

    async def attempt_recovery(
        self,
        bus: ConversationEventBus,
        client: OpenRouterClient,
        container_id: str,
        messages: list[dict],
        last_response: str,
        auth_token: str,
        attempt: int = 0,
    ) -> None:
        """Check build, retry with LLM fix if failed. Max MAX_RETRIES attempts."""
        if attempt >= self.MAX_RETRIES:
            logger.warning(
                "build_recovery_max_retries",
                container_id=container_id,
                attempts=self.MAX_RETRIES,
            )
            await bus.emit(
                "status",
                StatusEventData(
                    status="fixing_errors",
                    message=f"Build failed after {self.MAX_RETRIES} retries. Please check errors.",
                ),
            )
            return

        # Wait for filesystem to settle (Go uses 3s)
        await asyncio.sleep(3)

        # Run build check
        result = await self._backend.exec_command(
            container_id, "go build ./...", "backend", auth_token
        )
        exit_code = result.get("exitCode", -1)
        output = result.get("output", "")

        if exit_code == 0:
            logger.info(
                "build_recovery_success",
                container_id=container_id,
                attempt=attempt,
            )
            # Clear error cache on successful build
            self._error_cache.pop(container_id, None)
            return

        # Cache this error for future retries (keep last 3)
        cached = self._error_cache.setdefault(container_id, [])
        cached.append(output)
        if len(cached) > 3:
            self._error_cache[container_id] = cached[-3:]

        # Build failed -- send error to LLM
        logger.info(
            "build_recovery_retry",
            container_id=container_id,
            attempt=attempt + 1,
        )
        await bus.emit(
            "status",
            StatusEventData(
                status="fixing_errors",
                message=f"Build failed, auto-fixing (attempt {attempt + 1}/{self.MAX_RETRIES})...",
            ),
        )

        error_prompt = (
            f"The Go backend build failed with the following error:\n\n"
            f"```\n{output}\n```\n\n"
            f"Please fix the code. Only rewrite the file(s) that contain errors. "
            f"Use <guru-write> tags to write the corrected file(s)."
        )

        # Inject cached previous errors so LLM avoids repeating the same fixes
        cached_errors = self._error_cache.get(container_id, [])
        if len(cached_errors) > 1:
            # Exclude the current error (last entry) -- only show truly previous ones
            previous = cached_errors[:-1]
            error_prompt += (
                "\n\nPrevious build errors that were already attempted:\n"
                + "\n---\n".join(previous)
                + "\n\nDo NOT repeat the same fixes. Try a different approach."
            )

        recovery_messages = messages + [
            {"role": "assistant", "content": last_response},
            {"role": "user", "content": error_prompt},
        ]

        # Stream fix response
        fix_parts: list[str] = []
        async for token in client.stream_chat(recovery_messages):
            fix_parts.append(token)
            await bus.emit("assistant", AssistantEventData(content=token))
        fix_response = "".join(fix_parts)

        # Parse and execute fix commands
        fix_processed = parse_guru_tags(fix_response)
        if fix_processed.has_commands:
            await self._executor.execute_commands(
                container_id, fix_processed.commands, auth_token
            )

        # Recurse
        await self.attempt_recovery(
            bus,
            client,
            container_id,
            messages,
            fix_response,
            auth_token,
            attempt + 1,
        )
