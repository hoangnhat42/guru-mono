"""Tool executor that dispatches parsed guru-tag commands to backend-go APIs."""

from __future__ import annotations

import asyncio

import structlog

from src.clients.backend_go import BackendGoClient
from src.tools.models import ExecResult, GuruCommand

logger = structlog.get_logger()


class ToolExecutor:
    """Executes parsed guru-tag commands via BackendGoClient.

    Write commands run in parallel via asyncio.gather.
    All other command types run sequentially in order.
    Backend is restarted after any write targets a backend/ path.
    """

    def __init__(self, client: BackendGoClient) -> None:
        self._client = client

    async def execute_commands(
        self,
        container_id: str,
        commands: list[GuruCommand],
        auth_token: str = "",
    ) -> list[ExecResult]:
        """Execute a list of guru commands, writes in parallel, others sequentially."""
        writes = [c for c in commands if c.type == "write"]
        others = [c for c in commands if c.type != "write"]

        results: list[ExecResult] = []

        # Execute all writes in parallel (frontend files first for faster HMR pickup)
        if writes:
            writes.sort(key=lambda c: (1 if c.file_path.startswith("backend/") else 0, c.file_path))
            write_results = await asyncio.gather(
                *[self._execute_write(container_id, cmd, auth_token) for cmd in writes]
            )
            results.extend(write_results)

            # Restart backend if any write targeted backend/ files
            if any(cmd.file_path.startswith("backend/") for cmd in writes):
                await self._restart_backend(container_id, auth_token)

        # Execute non-write commands sequentially
        for cmd in others:
            result = await self._execute_command(container_id, cmd, auth_token)
            results.append(result)

        return results

    async def _execute_write(
        self, container_id: str, cmd: GuruCommand, auth_token: str
    ) -> ExecResult:
        """Execute a single write command."""
        scope = "backend" if cmd.file_path.startswith("backend/") else "frontend"
        result = await self._client.write_file(
            container_id, cmd.file_path, cmd.content, auth_token
        )
        success = bool(result)
        return ExecResult(
            command=f"write {cmd.file_path}",
            scope=scope,
            output=result.get("message", "") if result else "write failed",
            exit_code=0 if success else 1,
            success=success,
        )

    async def _execute_command(
        self, container_id: str, cmd: GuruCommand, auth_token: str
    ) -> ExecResult:
        """Execute a single non-write command."""
        if cmd.type == "rename":
            result = await self._client.rename_file(
                container_id, cmd.old_path, cmd.new_path, auth_token
            )
            return ExecResult(
                command=f"rename {cmd.old_path} -> {cmd.new_path}",
                scope=cmd.scope or "frontend",
                output=result.get("message", "") if result else "rename failed",
                exit_code=0 if result else 1,
                success=bool(result),
            )

        if cmd.type == "delete":
            result = await self._client.delete_file(
                container_id, cmd.file_path, auth_token
            )
            return ExecResult(
                command=f"delete {cmd.file_path}",
                scope=cmd.scope or "frontend",
                output=result.get("message", "") if result else "delete failed",
                exit_code=0 if result else 1,
                success=bool(result),
            )

        if cmd.type == "add-dependency":
            if cmd.scope == "backend":
                result = await self._client.exec_command(
                    container_id, f"go get {cmd.package}", "backend", auth_token
                )
            else:
                result = await self._client.add_dependency(
                    container_id, cmd.package, False, auth_token
                )
            return ExecResult(
                command=f"add-dependency {cmd.package}",
                scope=cmd.scope or "frontend",
                output=result.get("output", "") if result else "add-dependency failed",
                exit_code=result.get("exitCode", 0) if result else 1,
                success=bool(result),
            )

        if cmd.type == "exec":
            result = await self._client.exec_command(
                container_id, cmd.command, cmd.scope or "backend", auth_token
            )
            return ExecResult(
                command=f"exec {cmd.command}",
                scope=cmd.scope or "backend",
                output=result.get("output", "") if result else "exec failed",
                exit_code=result.get("exitCode", 0) if result else 1,
                success=bool(result),
            )

        if cmd.type == "db-push":
            await self._restart_backend(container_id, auth_token)
            return ExecResult(
                command="db-push",
                scope=cmd.scope or "backend",
                output="backend restarted for db-push",
                exit_code=0,
                success=True,
            )

        logger.warning("unknown_command_type", type=cmd.type)
        return ExecResult(
            command=f"unknown:{cmd.type}",
            scope=cmd.scope or "unknown",
            output=f"unknown command type: {cmd.type}",
            exit_code=1,
            success=False,
        )

    async def _restart_backend(
        self, container_id: str, auth_token: str
    ) -> None:
        """Stop and start the backend service."""
        await self._client.stop_backend(container_id, auth_token)
        await self._client.start_backend(container_id, auth_token)
