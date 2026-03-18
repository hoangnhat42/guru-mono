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
            return resp.json().get("data", [])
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
            return resp.json().get("data", {}).get("content", "")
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
            return resp.json().get("data", {})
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
            return resp.json().get("data", [])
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
            return resp.json().get("data", [])
        except httpx.HTTPError as exc:
            logger.warning("backend_go_error", method="get_documents", error=str(exc))
            return []
