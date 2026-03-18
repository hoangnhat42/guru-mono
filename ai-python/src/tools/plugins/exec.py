"""Exec tool plugin -- wraps ToolExecutor command execution."""

from __future__ import annotations

from typing import TYPE_CHECKING

from src.tools.models import GuruCommand
from src.tools.plugin import ToolPlugin, ToolResult

if TYPE_CHECKING:
    from src.tools.executor import ToolExecutor


class ExecPlugin(ToolPlugin):
    """Execute a command in a container via ToolExecutor."""

    def __init__(self, executor: ToolExecutor) -> None:
        self._executor = executor

    @property
    def name(self) -> str:
        return "exec_command"

    @property
    def description(self) -> str:
        return "Execute command in container"

    async def execute(self, params: dict, context: dict) -> ToolResult:
        """Execute a command using ToolExecutor._execute_command.

        Expected params: command, scope (optional, defaults to 'backend')
        Expected context: container_id, auth_token
        """
        container_id = context.get("container_id", "")
        auth_token = context.get("auth_token", "")
        command = params.get("command", "")
        scope = params.get("scope", "backend")

        cmd = GuruCommand(type="exec", command=command, scope=scope)
        result = await self._executor._execute_command(container_id, cmd, auth_token)

        return ToolResult(
            success=result.success,
            output=result.output,
            data={
                "command": result.command,
                "scope": result.scope,
                "exit_code": result.exit_code,
            },
        )
