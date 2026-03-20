"""ExecCommandTool — execute a shell command in the user's container."""
from dataclasses import dataclass, field
from typing import Optional

from .base import BackendGoClient


@dataclass
class ExecCommandAction:
    command: str
    scope: str = "frontend"


@dataclass
class ExecCommandResult:
    stdout: str
    stderr: str
    exit_code: int
    success: bool


class ExecCommandTool:
    name = "exec_command"
    description = (
        "Execute a shell command inside the user's project container. "
        "The scope parameter selects which service to run in: 'frontend' or 'backend'."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self,
        container_id: str,
        auth_token: Optional[str],
        action: ExecCommandAction,
    ) -> ExecCommandResult:
        http = await self.client.get_client()
        try:
            resp = await http.post(
                f"/containers/{container_id}/exec",
                headers=self.client._headers(auth_token),
                json={"command": action.command, "scope": action.scope},
                timeout=120.0,
            )
            resp.raise_for_status()
            data = resp.json()
            return ExecCommandResult(
                stdout=data.get("stdout", ""),
                stderr=data.get("stderr", ""),
                exit_code=data.get("exitCode", 0),
                success=data.get("exitCode", 0) == 0,
            )
        except Exception as e:
            return ExecCommandResult(
                stdout="", stderr=str(e), exit_code=1, success=False
            )
        finally:
            await http.aclose()

    @staticmethod
    def to_openai_tool() -> dict:
        return {
            "type": "function",
            "function": {
                "name": ExecCommandTool.name,
                "description": ExecCommandTool.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "command": {
                            "type": "string",
                            "description": "The shell command to execute.",
                        },
                        "scope": {
                            "type": "string",
                            "enum": ["frontend", "backend"],
                            "description": "Which service to run the command in.",
                            "default": "frontend",
                        },
                    },
                    "required": ["command"],
                },
            },
        }
