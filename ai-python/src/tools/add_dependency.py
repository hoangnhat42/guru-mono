"""AddDependencyTool — add a package dependency to the user's project."""
from dataclasses import dataclass
from typing import Optional

from .base import BackendGoClient


@dataclass
class AddDependencyAction:
    package: str
    scope: str = "frontend"
    is_dev: bool = False


@dataclass
class AddDependencyResult:
    success: bool
    output: str


class AddDependencyTool:
    name = "add_dependency"
    description = (
        "Add a package dependency to the user's project. Specify the package name, "
        "the scope ('frontend' or 'backend'), and whether it is a dev dependency."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self,
        container_id: str,
        auth_token: Optional[str],
        action: AddDependencyAction,
    ) -> AddDependencyResult:
        http = await self.client.get_client()
        try:
            resp = await http.post(
                f"/containers/{container_id}/dependencies",
                headers=self.client._headers(auth_token),
                json={
                    "packageName": action.package,
                    "isDev": action.is_dev,
                    "scope": action.scope,
                },
            )
            resp.raise_for_status()
            data = resp.json()
            return AddDependencyResult(
                success=True,
                output=data.get("output", f"Added {action.package}"),
            )
        except Exception as e:
            return AddDependencyResult(success=False, output=str(e))
        finally:
            await http.aclose()

    @staticmethod
    def to_openai_tool() -> dict:
        return {
            "type": "function",
            "function": {
                "name": AddDependencyTool.name,
                "description": AddDependencyTool.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "package": {
                            "type": "string",
                            "description": "The package name to install (e.g. 'axios', 'express').",
                        },
                        "scope": {
                            "type": "string",
                            "enum": ["frontend", "backend"],
                            "description": "Which service to add the dependency to.",
                            "default": "frontend",
                        },
                        "is_dev": {
                            "type": "boolean",
                            "description": "Whether this is a dev dependency.",
                            "default": False,
                        },
                    },
                    "required": ["package"],
                },
            },
        }
