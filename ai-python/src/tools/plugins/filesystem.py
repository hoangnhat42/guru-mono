"""Filesystem tool plugin -- wraps ToolExecutor write operations."""

from __future__ import annotations

from typing import TYPE_CHECKING

from src.tools.models import GuruCommand
from src.tools.plugin import ToolPlugin, ToolResult

if TYPE_CHECKING:
    from src.tools.executor import ToolExecutor


class FilesystemPlugin(ToolPlugin):
    """Write file content to a container via ToolExecutor."""

    def __init__(self, executor: ToolExecutor) -> None:
        self._executor = executor

    @property
    def name(self) -> str:
        return "write_file"

    @property
    def description(self) -> str:
        return "Write file content to container"

    async def execute(self, params: dict, context: dict) -> ToolResult:
        """Write a file using ToolExecutor._execute_write.

        Expected params: file_path, content
        Expected context: container_id, auth_token
        """
        container_id = context.get("container_id", "")
        auth_token = context.get("auth_token", "")
        file_path = params.get("file_path", "")
        content = params.get("content", "")

        cmd = GuruCommand(type="write", file_path=file_path, content=content)
        result = await self._executor._execute_write(container_id, cmd, auth_token)

        return ToolResult(
            success=result.success,
            output=result.output,
            data={
                "command": result.command,
                "scope": result.scope,
                "exit_code": result.exit_code,
            },
        )
