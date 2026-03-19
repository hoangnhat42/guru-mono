"""Build recovery service -- detects Go compile failures and retries with LLM fix.

Refactored to extend BuildRecoveryBase for shared retry logic.
"""

from __future__ import annotations

import asyncio
import re

import structlog

from src.clients.backend_go import BackendGoClient
from src.events.bus import ConversationEventBus
from src.events.types import StatusEventData
from src.llm.client import OpenRouterClient
from src.recovery.base import BuildError, BuildRecoveryBase
from src.tools.executor import ToolExecutor

logger = structlog.get_logger()

# Go build error pattern: ./file.go:line:col: message
_GO_ERROR_RE = re.compile(r"\.?/?(\S+\.go):(\d+):(\d+):\s*(.+)")


class BuildRecoveryService(BuildRecoveryBase):
    """Check Go build output and retry with LLM-generated fixes.

    Preserves the original API (attempt_recovery) for backward compatibility.
    """

    MAX_RETRIES = 2

    def parse_errors(self, output: str) -> list[BuildError]:
        """Parse Go build errors."""
        errors: list[BuildError] = []
        for match in _GO_ERROR_RE.finditer(output):
            errors.append(BuildError(
                file_path=match.group(1),
                line=int(match.group(2)),
                column=int(match.group(3)),
                message=match.group(4).strip(),
                raw=match.group(0),
            ))
        if not errors and output.strip():
            errors.append(BuildError(raw=output, message=output[:300]))
        return errors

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
        """Check build, retry with LLM fix if failed. Max MAX_RETRIES attempts.

        Preserves the original recursive API for backward compatibility with pipeline.py.
        """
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

        # Wait for filesystem to settle
        await asyncio.sleep(3)

        build_result = await self.run_build(
            container_id, "go build ./...", "backend", auth_token
        )

        if build_result.success:
            logger.info(
                "build_recovery_success",
                container_id=container_id,
                attempt=attempt,
            )
            self._error_cache.pop(container_id, None)
            return

        # Cache error
        cached = self._error_cache.setdefault(container_id, [])
        cached.append(build_result.raw_output)
        if len(cached) > 3:
            self._error_cache[container_id] = cached[-3:]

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

        await self.attempt_fix(
            bus, client, container_id, messages,
            last_response, auth_token, build_result, attempt
        )

        # Recurse
        await self.attempt_recovery(
            bus, client, container_id, messages,
            last_response, auth_token, attempt + 1,
        )
