"""ReadFileTool — read content of a file in the user's project."""
from dataclasses import dataclass
from typing import Optional

from .base import BackendGoClient


@dataclass
class ReadFileAction:
    file_path: str


@dataclass
class ReadFileResult:
    content: str
    exists: bool


class ReadFileTool:
    name = "read_file"
    description = (
        "Read the content of a file in the user's project. The file_path is relative "
        "to project root. Returns the file content and whether the file exists."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self,
        container_id: str,
        auth_token: Optional[str],
        action: ReadFileAction,
    ) -> ReadFileResult:
        http = await self.client.get_client()
        try:
            resp = await http.get(
                f"/containers/{container_id}/file",
                params={"path": action.file_path},
                headers=self.client._headers(auth_token),
            )
            resp.raise_for_status()
            data = resp.json()
            content = data.get("content") or data.get("data", {}).get("content", "")
            return ReadFileResult(content=content, exists=True)
        except Exception:
            return ReadFileResult(content="", exists=False)
        finally:
            await http.aclose()

    @staticmethod
    def to_openai_tool() -> dict:
        return {
            "type": "function",
            "function": {
                "name": ReadFileTool.name,
                "description": ReadFileTool.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "file_path": {
                            "type": "string",
                            "description": "Relative path to the file (e.g. 'src/App.tsx').",
                        },
                    },
                    "required": ["file_path"],
                },
            },
        }
