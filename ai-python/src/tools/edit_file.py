"""EditFileTool — token-efficient partial file editing."""
import re
from dataclasses import dataclass
from typing import Optional

from .base import BackendGoClient


def _normalize_ws(text: str) -> str:
    """Collapse all whitespace runs to a single space for fuzzy comparison."""
    return re.sub(r"\s+", " ", text.strip())


def _fuzzy_replace(original: str, old_content: str, new_content: str) -> Optional[str]:
    """Replace old_content in original using whitespace-normalized matching.

    Finds the region in *original* whose normalised form matches normalised
    *old_content*, then replaces that exact region with *new_content*.
    """
    norm_old = _normalize_ws(old_content)
    # Slide a window over original lines to find the matching region
    old_lines = old_content.splitlines()
    orig_lines = original.splitlines(keepends=True)
    window = len(old_lines)
    for i in range(len(orig_lines) - window + 1):
        candidate = "".join(orig_lines[i : i + window])
        if _normalize_ws(candidate) == norm_old:
            return "".join(orig_lines[:i]) + new_content + "".join(orig_lines[i + window :])
    return None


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

            # Step 2: Verify old_content exists (with whitespace-normalized fallback)
            if action.old_content not in current:
                # Fallback: try matching with normalized whitespace
                normalized_current = _normalize_ws(current)
                normalized_old = _normalize_ws(action.old_content)
                if normalized_old not in normalized_current:
                    return EditFileResult(
                        success=False,
                        message=(
                            "old_content not found in file (even after whitespace normalization). "
                            "Use read_file first to get exact content, then retry."
                        ),
                    )
                # Find the actual substring in original text by matching normalized positions
                updated = _fuzzy_replace(current, action.old_content, action.new_content)
                if updated is None:
                    return EditFileResult(
                        success=False,
                        message="Fuzzy match failed. Use read_file to get exact content.",
                    )
            else:
                # Step 3: Exact match — replace once and write back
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
