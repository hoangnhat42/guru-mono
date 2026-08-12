"""Build recovery — detects build errors after file writes and triggers auto-fix.

After writing files, checks if the frontend (Vite) or backend (Go) build is broken.
If so, returns the error for the agent to fix in the next iteration.
Also checks if the preview actually loads (Replit-style reflection).
"""
import asyncio
import logging
from src.tools.base import BackendGoClient

logger = logging.getLogger(__name__)
MAX_RETRIES = 3


class BuildRecovery:
    def __init__(self, backend_client: BackendGoClient):
        self.client = backend_client

    async def check_frontend(self, container_id: str, auth_token: str) -> dict | None:
        try:
            http = await self.client.get_client()
            resp = await http.post(
                f"/containers/{container_id}/exec",
                json={"command": "bun run build 2>&1 | tail -50", "scope": "frontend"},
                headers=self.client._headers(auth_token), timeout=60.0,
            )
            if resp.status_code < 400:
                data = resp.json()
                if data.get("exitCode", 0) != 0:
                    output = data.get("stdout", "") + data.get("stderr", "")
                    return {"error": output, "scope": "frontend"}
        except Exception as e:
            logger.warning(f"Frontend build check failed: {e}")
        return None

    async def check_backend(self, container_id: str, auth_token: str) -> dict | None:
        try:
            http = await self.client.get_client()
            resp = await http.get(
                f"/containers/{container_id}/backend/status",
                headers=self.client._headers(auth_token),
            )
            if resp.status_code < 400:
                data = resp.json()
                status = data.get("status") or data.get("data", {}).get("status", "")
                if status in ("error", "failed"):
                    error = data.get("error") or data.get("data", {}).get("error", "Build failed")
                    return {"error": error, "scope": "backend"}
        except Exception as e:
            logger.warning(f"Backend build check failed: {e}")
        return None

    async def check_preview_loads(self, container_id: str, auth_token: str) -> dict | None:
        try:
            http = await self.client.get_client()
            resp = await http.get(
                f"/containers/{container_id}/ready",
                headers=self.client._headers(auth_token), timeout=10.0,
            )
            if resp.status_code >= 400:
                return {"error": "Preview not loading — app may have crashed", "scope": "frontend"}
        except Exception as e:
            logger.warning(f"Preview health check failed: {e}")
        return None

    async def check_after_writes(self, container_id: str, auth_token: str, file_paths: list[str]) -> dict | None:
        await asyncio.sleep(2)  # Wait for HMR/Air
        scopes = set()
        for fp in file_paths:
            scopes.add("backend" if fp.startswith("backend/") else "frontend")
        for scope in scopes:
            if scope == "backend":
                result = await self.check_backend(container_id, auth_token)
            else:
                result = await self.check_frontend(container_id, auth_token)
            if result:
                return result
        if "frontend" in scopes:
            return await self.check_preview_loads(container_id, auth_token)
        return None
