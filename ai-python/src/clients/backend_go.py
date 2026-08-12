"""Typed async HTTP client for the backend-go service."""

from __future__ import annotations

import httpx
import structlog

logger = structlog.get_logger()


class BackendGoClient:
    """Async client that fetches project data from backend-go endpoints.

    Each method returns a sensible empty default on any HTTP or connection error,
    so callers never need to handle exceptions from this layer.
    """

    def __init__(self, http_client: httpx.AsyncClient, base_url: str) -> None:
        self._client = http_client
        self._base_url = base_url.rstrip("/")

    def _headers(self, auth_token: str) -> dict[str, str]:
        headers: dict[str, str] = {}
        if auth_token:
            headers["Authorization"] = f"Bearer {auth_token}"
        return headers

    async def get_file_tree(
        self, container_id: str, auth_token: str = ""
    ) -> list[dict]:
        """GET /containers/{container_id}/file-tree"""
        try:
            resp = await self._client.get(
                f"{self._base_url}/containers/{container_id}/file-tree",
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            data = resp.json()
            return data.get("fileTree", data.get("data", []))
        except httpx.HTTPError as exc:
            logger.warning("backend_go_error", method="get_file_tree", error=str(exc))
            return []

    async def get_file_content(
        self, container_id: str, file_path: str, auth_token: str = ""
    ) -> str:
        """GET /containers/{container_id}/file?path=X"""
        try:
            resp = await self._client.get(
                f"{self._base_url}/containers/{container_id}/file",
                params={"path": file_path},
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            data = resp.json()
            # Backend-Go returns {"content": "..."} directly
            if "content" in data:
                return data["content"]
            return data.get("data", {}).get("content", "")
        except httpx.HTTPError as exc:
            logger.warning(
                "backend_go_error", method="get_file_content", error=str(exc)
            )
            return ""

    async def get_backend_status(
        self, container_id: str, auth_token: str = ""
    ) -> dict:
        """GET /containers/{container_id}/backend/status"""
        try:
            resp = await self._client.get(
                f"{self._base_url}/containers/{container_id}/backend/status",
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            data = resp.json()
            # Backend-Go returns status fields at top level, not wrapped in "data"
            if "status" in data:
                return data
            return data.get("data", {})
        except httpx.HTTPError as exc:
            logger.warning(
                "backend_go_error", method="get_backend_status", error=str(exc)
            )
            return {}

    async def get_phases(
        self, container_id: str, auth_token: str = ""
    ) -> list[dict]:
        """GET /containers/{container_id}/phases"""
        try:
            resp = await self._client.get(
                f"{self._base_url}/containers/{container_id}/phases",
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            data = resp.json()
            return data.get("phases", data.get("data", []))
        except httpx.HTTPError as exc:
            logger.warning("backend_go_error", method="get_phases", error=str(exc))
            return []

    async def get_documents(
        self, container_id: str, auth_token: str = ""
    ) -> list[dict]:
        """GET /containers/{container_id}/documents"""
        try:
            resp = await self._client.get(
                f"{self._base_url}/containers/{container_id}/documents",
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            data = resp.json()
            return data.get("documents", data.get("data", []))
        except httpx.HTTPError as exc:
            logger.warning("backend_go_error", method="get_documents", error=str(exc))
            return []

    # ------------------------------------------------------------------
    # Write / mutation operations
    # ------------------------------------------------------------------

    async def write_file(
        self, container_id: str, path: str, content: str, auth_token: str = ""
    ) -> dict:
        """PUT /containers/{container_id}/files"""
        try:
            resp = await self._client.put(
                f"{self._base_url}/containers/{container_id}/files",
                json={"path": path, "content": content},
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            return resp.json()
        except httpx.HTTPError as exc:
            logger.warning("backend_go_error", method="write_file", error=str(exc))
            return {}

    async def rename_file(
        self,
        container_id: str,
        old_path: str,
        new_path: str,
        auth_token: str = "",
    ) -> dict:
        """PUT /containers/{container_id}/files/rename"""
        try:
            resp = await self._client.put(
                f"{self._base_url}/containers/{container_id}/files/rename",
                json={"oldPath": old_path, "newPath": new_path},
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            return resp.json()
        except httpx.HTTPError as exc:
            logger.warning("backend_go_error", method="rename_file", error=str(exc))
            return {}

    async def delete_file(
        self, container_id: str, path: str, auth_token: str = ""
    ) -> dict:
        """DELETE /containers/{container_id}/files"""
        try:
            resp = await self._client.request(
                "DELETE",
                f"{self._base_url}/containers/{container_id}/files",
                json={"path": path},
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            return resp.json()
        except httpx.HTTPError as exc:
            logger.warning("backend_go_error", method="delete_file", error=str(exc))
            return {}

    async def add_dependency(
        self,
        container_id: str,
        package_name: str,
        is_dev: bool = False,
        auth_token: str = "",
    ) -> dict:
        """POST /containers/{container_id}/dependencies"""
        try:
            resp = await self._client.post(
                f"{self._base_url}/containers/{container_id}/dependencies",
                json={"packageName": package_name, "isDev": is_dev},
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            return resp.json()
        except httpx.HTTPError as exc:
            logger.warning("backend_go_error", method="add_dependency", error=str(exc))
            return {}

    async def exec_command(
        self,
        container_id: str,
        command: str,
        scope: str = "backend",
        auth_token: str = "",
    ) -> dict:
        """POST /containers/{container_id}/exec"""
        try:
            resp = await self._client.post(
                f"{self._base_url}/containers/{container_id}/exec",
                json={"command": command, "scope": scope},
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            return resp.json()
        except httpx.HTTPError as exc:
            logger.warning("backend_go_error", method="exec_command", error=str(exc))
            return {}

    async def create_phases(
        self,
        container_id: str,
        phases: list[dict],
        auth_token: str = "",
    ) -> dict:
        """POST /containers/{container_id}/phases"""
        try:
            resp = await self._client.post(
                f"{self._base_url}/containers/{container_id}/phases",
                json=phases,
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            return resp.json()
        except httpx.HTTPError as exc:
            logger.warning("backend_go_error", method="create_phases", error=str(exc))
            return {}

    async def complete_phase(
        self,
        container_id: str,
        phase_key: str,
        summary: str = "",
        auth_token: str = "",
    ) -> dict:
        """PATCH /containers/{container_id}/phases/{phase_key}"""
        try:
            resp = await self._client.patch(
                f"{self._base_url}/containers/{container_id}/phases/{phase_key}",
                json={"summary": summary},
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            return resp.json()
        except httpx.HTTPError as exc:
            logger.warning("backend_go_error", method="complete_phase", error=str(exc))
            return {}

    async def start_backend(
        self, container_id: str, auth_token: str = ""
    ) -> dict:
        """POST /containers/{container_id}/backend/start"""
        try:
            resp = await self._client.post(
                f"{self._base_url}/containers/{container_id}/backend/start",
                json={},
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            return resp.json()
        except httpx.HTTPError as exc:
            logger.warning("backend_go_error", method="start_backend", error=str(exc))
            return {}

    async def stop_backend(
        self, container_id: str, auth_token: str = ""
    ) -> dict:
        """POST /containers/{container_id}/backend/stop"""
        try:
            resp = await self._client.post(
                f"{self._base_url}/containers/{container_id}/backend/stop",
                json={},
                headers=self._headers(auth_token),
            )
            resp.raise_for_status()
            return resp.json()
        except httpx.HTTPError as exc:
            logger.warning("backend_go_error", method="stop_backend", error=str(exc))
            return {}
