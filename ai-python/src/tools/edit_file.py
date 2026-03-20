"""EditFileTool — token-efficient partial file editing."""
from dataclasses import dataclass
from typing import Optional

from .base import BackendGoClient


@dataclass
class EditFileAction:
    file_path: str
    old_content: str
    new_content: str


@dataclass
class EditFileResult:
    success: bool
    message: str


class EditFileTool:
    name = "edit_file"
    description = (
        "Edit a specific part of an existing file by replacing old_content with "
        "new_content. Much more token-efficient than write_file for small changes. "
        "IMPORTANT: old_content must match EXACTLY (including whitespace/indentation). "
        "Use read_file first to get the current content, then use edit_file to change it."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self,
        container_id: str,
        auth_token: Optional[str],
        action: EditFileAction,
    ) -> EditFileResult:
        http = await self.client.get_client()
        headers = self.client._headers(auth_token)

        try:
            # Step 1: Read current file content
            try:
                resp = await http.get(
                    f"/containers/{container_id}/file",
                    params={"path": action.file_path},
                    headers=headers,
                )
                resp.raise_for_status()
                data = resp.json()
                current = data.get("content") or data.get("data", {}).get("content", "")
            except Exception as e:
                return EditFileResult(success=False, message=f"Failed to read file: {e}")

            # Step 2: Verify old_content exists
            if action.old_content not in current:
                return EditFileResult(
                    success=False,
                    message=(
                        "old_content not found in file. Make sure it matches exactly "
                        "(including whitespace and indentation)."
                    ),
                )

            # Step 3: Replace once and write back
            updated = current.replace(action.old_content, action.new_content, 1)
            try:
                resp = await http.put(
                    f"/containers/{container_id}/files",
                    headers=headers,
                    json={"path": action.file_path, "content": updated},
                )
                resp.raise_for_status()
                return EditFileResult(success=True, message=f"Edited {action.file_path}")
            except Exception as e:
                return EditFileResult(success=False, message=f"Failed to write file: {e}")
        finally:
            await http.aclose()

    @staticmethod
    def to_openai_tool() -> dict:
        return {
            "type": "function",
            "function": {
                "name": EditFileTool.name,
                "description": EditFileTool.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "file_path": {
                            "type": "string",
                            "description": "Relative path to the file to edit.",
                        },
                        "old_content": {
                            "type": "string",
                            "description": "The exact content to find and replace.",
                        },
                        "new_content": {
                            "type": "string",
                            "description": "The new content to replace old_content with.",
                        },
                    },
                    "required": ["file_path", "old_content", "new_content"],
                },
            },
        }
