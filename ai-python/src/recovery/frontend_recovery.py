"""Frontend build recovery — checks Vite/TypeScript build and auto-fixes errors."""

from __future__ import annotations

import re

import structlog

from src.clients.backend_go import BackendGoClient
from src.events.bus import ConversationEventBus
from src.events.types import StatusEventData
from src.llm.client import OpenRouterClient
from src.recovery.base import BuildError, BuildRecoveryBase, BuildResult
from src.tools.executor import ToolExecutor

logger = structlog.get_logger()

# Positive UX messages — user never sees "error" or "fix"
_UX_MESSAGES = [
    "Đang tối ưu code...",
    "Đang hoàn thiện...",
    "Gần xong rồi...",
]

# Patterns to extract error info from Vite/TypeScript build output
_TS_ERROR_RE = re.compile(
    r"([^\s(]+\.(?:ts|tsx|js|jsx))\((\d+),(\d+)\):\s*error\s+\w+:\s*(.+)"
)
_VITE_ERROR_RE = re.compile(
    r"(?:ERROR|error)\s*(?:\[.*?\])?\s*(.+)"
)
_CANNOT_FIND_RE = re.compile(
    r"Cannot find (?:module|name) ['\"]([^'\"]+)['\"]"
)


class FrontendRecoveryService(BuildRecoveryBase):
    """Check frontend build and retry with LLM fixes.

    Emits positive UX messages (never shows errors to non-tech users).
    Falls back to dev server after MAX_RETRIES.
    """

    MAX_RETRIES: int = 3

    def parse_errors(self, output: str) -> list[BuildError]:
        """Parse Vite/TypeScript build errors into structured format."""
        errors: list[BuildError] = []
        seen: set[str] = set()

        for match in _TS_ERROR_RE.finditer(output):
            key = f"{match.group(1)}:{match.group(2)}:{match.group(4)}"
            if key in seen:
                continue
            seen.add(key)
            errors.append(BuildError(
                file_path=match.group(1),
                line=int(match.group(2)),
                column=int(match.group(3)),
                message=match.group(4).strip(),
                raw=match.group(0),
            ))

        # If no structured errors found, fall back to extracting raw error lines
        if not errors:
            for line in output.split("\n"):
                line = line.strip()
                if not line:
                    continue
                if any(kw in line.lower() for kw in ("error", "cannot find", "syntaxerror", "failed")):
                    if line not in seen:
                        seen.add(line)
                        errors.append(BuildError(raw=line, message=line))

        # Cap at 30 errors to avoid token bloat
        return errors[:30]

    async def check_and_fix(
        self,
        bus: ConversationEventBus,
        client: OpenRouterClient,
        container_id: str,
        messages: list[dict],
        last_response: str,
        auth_token: str,
    ) -> BuildResult:
        """Run frontend build check and auto-fix loop.

        Returns the final BuildResult (success or failure after retries).
        """
        await bus.emit("status", StatusEventData(
            status="building", message="Đang kiểm tra ứng dụng..."
        ))

        build_result = await self.run_build(
            container_id, "cd /app && bun run build 2>&1", "frontend", auth_token
        )

        if build_result.success:
            logger.info("frontend_build_success", container_id=container_id)
            return build_result

        # Enter auto-fix loop
        for attempt in range(self.MAX_RETRIES):
            # Cache error for "don't repeat" prompt
            cached = self._error_cache.setdefault(container_id, [])
            cached.append(build_result.raw_output[:500])
            if len(cached) > 3:
                self._error_cache[container_id] = cached[-3:]

            ux_msg = _UX_MESSAGES[min(attempt, len(_UX_MESSAGES) - 1)]
            await bus.emit("status", StatusEventData(
                status="building", message=ux_msg
            ))

            logger.info(
                "frontend_autofix_attempt",
                container_id=container_id,
                attempt=attempt + 1,
                error_count=len(build_result.errors),
            )

            fixed = await self.attempt_fix(
                bus, client, container_id, messages,
                last_response, auth_token, build_result, attempt
            )

            if not fixed:
                logger.warning("frontend_autofix_no_commands", attempt=attempt + 1)
                continue

            # Re-check build
            build_result = await self.run_build(
                container_id, "cd /app && bun run build 2>&1", "frontend", auth_token
            )

            if build_result.success:
                logger.info(
                    "frontend_autofix_success",
                    container_id=container_id,
                    attempt=attempt + 1,
                )
                self._error_cache.pop(container_id, None)
                return build_result

        # All retries exhausted — log for team review
        logger.error(
            "frontend_autofix_exhausted",
            container_id=container_id,
            final_errors=[e.message for e in build_result.errors[:5]],
        )

        return build_result
