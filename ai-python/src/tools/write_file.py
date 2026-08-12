"""WriteFileTool — write content to a file in the user's project."""
from dataclasses import dataclass
from typing import Optional

from .base import BackendGoClient


@dataclass
class WriteFileAction:
    file_path: str
    content: str


@dataclass
class WriteFileResult:
    success: bool
    message: str


class WriteFileTool:
    name = "write_file"
    description = (
        "Write content to a file in the user's project. The file_path is relative "
        "to project root (e.g., 'src/App.tsx', 'backend/main.go'). Always write the "
        "COMPLETE file content — never partial updates."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self,
        container_id: str,
        auth_token: Optional[str],
        action: WriteFileAction,
    ) -> WriteFileResult:
        http = await self.client.get_client()
        try:
            resp = await http.put(
                f"/containers/{container_id}/files",
                headers=self.client._headers(auth_token),
                json={"path": action.file_path, "content": action.content},
            )
            resp.raise_for_status()
            return WriteFileResult(success=True, message=f"Wrote {action.file_path}")
        except Exception as e:
            return WriteFileResult(success=False, message=str(e))
        finally:
            await http.aclose()

    @staticmethod
    def to_openai_tool() -> dict:
        return {
            "type": "function",
            "function": {
                "name": WriteFileTool.name,
                "description": WriteFileTool.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "file_path": {
                            "type": "string",
                            "description": "Relative path to the file (e.g. 'src/App.tsx').",
                        },
                        "content": {
                            "type": "string",
                            "description": "The complete file content to write.",
                        },
                    },
                    "required": ["file_path", "content"],
                },
            },
        }
