"""Base class for tools that proxy to backend-go."""
import httpx
from typing import Optional


class BackendGoClient:
    """HTTP client for backend-go API.

    Creates a new httpx.AsyncClient per call because tools execute in
    different threads (OpenHands Conversation.run() runs in ThreadPoolExecutor,
    each tool call uses asyncio.run() which creates a new event loop).
    Reusing a client across event loops causes "bound to a different event loop" errors.
    """

    def __init__(self, base_url: str):
        self.base_url = base_url.rstrip("/")

    def create_client(self) -> httpx.AsyncClient:
        """Create a fresh async client. Caller must close it after use.

        Usage:
            async with client.create_client() as http:
                resp = await http.get(...)
        """
        return httpx.AsyncClient(base_url=self.base_url, timeout=60.0)

    async def get_client(self) -> httpx.AsyncClient:
        """Create a fresh client for each call (thread/event-loop safe).

        IMPORTANT: Caller should close this client after use via `await client.aclose()`.
        Prefer using `create_client()` with `async with` context manager instead.
        """
        return httpx.AsyncClient(base_url=self.base_url, timeout=60.0)

    async def close(self):
        """No-op — clients are created per-call and closed after use."""
        pass

    def _headers(self, auth_token: Optional[str] = None) -> dict:
        headers = {"Content-Type": "application/json"}
        if auth_token:
            headers["Authorization"] = f"Bearer {auth_token}"
        return headers
