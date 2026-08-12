"""ListFilesTool — list the file tree of the user's project."""
import json
from dataclasses import dataclass
from typing import Optional

from .base import BackendGoClient


@dataclass
class ListFilesAction:
    pass


@dataclass
class ListFilesResult:
    tree: str


class ListFilesTool:
    name = "list_files"
    description = (
        "List all files in the user's project as a file tree. "
        "Returns a JSON-formatted tree structure."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self,
        container_id: str,
        auth_token: Optional[str],
        action: ListFilesAction,
    ) -> ListFilesResult:
        http = await self.client.get_client()
        try:
            resp = await http.get(
                f"/containers/{container_id}/file-tree",
                headers=self.client._headers(auth_token),
            )
            resp.raise_for_status()
            data = resp.json()
            tree = data.get("fileTree") or data.get("data") or []
            return ListFilesResult(tree=json.dumps(tree, indent=2))
        except Exception as e:
            return ListFilesResult(tree=json.dumps({"error": str(e)}))
        finally:
            await http.aclose()

    @staticmethod
    def to_openai_tool() -> dict:
        return {
            "type": "function",
            "function": {
                "name": ListFilesTool.name,
                "description": ListFilesTool.description,
                "parameters": {
                    "type": "object",
                    "properties": {},
                    "required": [],
                },
            },
        }
