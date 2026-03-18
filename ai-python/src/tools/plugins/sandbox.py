"""Sandbox tool plugin -- executes code in isolated Docker containers."""

from __future__ import annotations

import asyncio
from typing import TYPE_CHECKING

import docker
import docker.errors
import structlog

from src.tools.plugin import ToolPlugin, ToolResult

if TYPE_CHECKING:
    from src.config import Settings

logger = structlog.get_logger()

# Language-to-image mapping
_LANGUAGE_IMAGES: dict[str, str] = {
    "python": "python:3.12-slim",
    "javascript": "node:20-slim",
    "typescript": "node:20-slim",
}


class SandboxPlugin(ToolPlugin):
    """Execute code in an isolated Docker sandbox container.

    Containers are ephemeral with strict resource limits:
    - 30-second timeout (configurable)
    - 256MB memory limit (configurable)
    - No network access
    - Read-only root filesystem (writable /tmp)
    - Destroyed after execution
    """

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client: docker.DockerClient | None = None

    def _get_client(self) -> docker.DockerClient:
        """Lazily create and cache Docker client."""
        if self._client is None:
            self._client = docker.DockerClient.from_env()
        return self._client

    @property
    def name(self) -> str:
        return "sandbox_exec"

    @property
    def description(self) -> str:
        return "Execute code in isolated Docker sandbox"

    async def execute(self, params: dict, context: dict) -> ToolResult:
        """Execute code in a sandboxed Docker container.

        Expected params:
            code (str): Source code to execute.
            language (str, optional): Language -- python, javascript, typescript.
                Defaults to 'python'.
            filename (str, optional): If provided, writes code to this file
                and executes it instead of using -c/-e.

        Returns:
            ToolResult with stdout as output and stderr/exit_code in data.
        """
        code = params.get("code", "")
        language = params.get("language", "python").lower()
        filename = params.get("filename")

        # Choose image based on language
        image = _LANGUAGE_IMAGES.get(language, self._settings.sandbox_image)

        # Build command
        if filename:
            # Write code to /tmp/<filename> and execute
            if language in ("javascript", "typescript"):
                command = ["sh", "-c", f"cat > /tmp/{filename} && node /tmp/{filename}"]
            else:
                command = ["sh", "-c", f"cat > /tmp/{filename} && python /tmp/{filename}"]
            stdin_data = code
        else:
            stdin_data = None
            if language in ("javascript", "typescript"):
                command = ["node", "-e", code]
            else:
                command = ["python", "-c", code]

        container = None
        try:
            client = self._get_client()
            logger.info("sandbox_container_creating", language=language, image=image)

            run_kwargs: dict = {
                "image": image,
                "command": command,
                "mem_limit": self._settings.sandbox_memory_limit,
                "network_mode": "none",
                "read_only": True,
                "tmpfs": {"/tmp": "size=64m"},
                "detach": True,
                "stdout": True,
                "stderr": True,
            }

            if stdin_data:
                run_kwargs["stdin_open"] = True

            container = await asyncio.to_thread(
                client.containers.run, **run_kwargs
            )

            if stdin_data:
                # Attach and send stdin data
                sock = container.attach_socket(params={"stdin": 1, "stream": 1})
                sock._sock.sendall(stdin_data.encode())
                sock._sock.close()

            logger.info("sandbox_container_started", container_id=container.short_id)

            # Wait for completion with timeout
            wait_result = await asyncio.to_thread(
                container.wait, timeout=self._settings.sandbox_timeout
            )
            exit_code = wait_result.get("StatusCode", -1)

            # Capture output
            stdout_bytes = await asyncio.to_thread(
                container.logs, stdout=True, stderr=False
            )
            stderr_bytes = await asyncio.to_thread(
                container.logs, stdout=False, stderr=True
            )

            stdout_str = self._truncate(stdout_bytes)
            stderr_str = self._truncate(stderr_bytes)

            logger.info(
                "sandbox_container_finished",
                container_id=container.short_id,
                exit_code=exit_code,
            )

            return ToolResult(
                success=exit_code == 0,
                output=stdout_str,
                data={
                    "stderr": stderr_str,
                    "exit_code": exit_code,
                    "language": language,
                },
            )

        except docker.errors.ContainerError as err:
            logger.warning("sandbox_container_error", error=str(err))
            return ToolResult(
                success=False,
                output=str(err),
                data={"exit_code": getattr(err, "exit_status", -1)},
            )
        except docker.errors.ImageNotFound:
            logger.warning("sandbox_image_not_found", image=image)
            return ToolResult(
                success=False,
                output=f"Docker image not found: {image}",
            )
        except (ConnectionError, TimeoutError, Exception) as err:
            # Timeout or connection errors -- kill container if running
            is_timeout = isinstance(err, (TimeoutError,)) or "timed out" in str(err).lower() or "read timed out" in str(err).lower()
            if is_timeout:
                logger.warning(
                    "sandbox_timeout",
                    timeout=self._settings.sandbox_timeout,
                )
                if container:
                    try:
                        await asyncio.to_thread(container.kill)
                    except Exception:
                        pass
                return ToolResult(
                    success=False,
                    output=f"Execution timed out after {self._settings.sandbox_timeout}s",
                )

            logger.exception("sandbox_error", error=str(err))
            return ToolResult(
                success=False,
                output=f"Sandbox error: {str(err)}",
            )
        finally:
            if container:
                try:
                    logger.info("sandbox_container_removing", container_id=container.short_id)
                    await asyncio.to_thread(container.remove, force=True)
                    logger.info("sandbox_container_removed", container_id=container.short_id)
                except Exception:
                    pass

    def _truncate(self, data: bytes) -> str:
        """Truncate output to max_output bytes, appending indicator if exceeded."""
        max_bytes = self._settings.sandbox_max_output
        if len(data) > max_bytes:
            return data[:max_bytes].decode("utf-8", errors="replace") + "\n... (truncated)"
        return data.decode("utf-8", errors="replace")
