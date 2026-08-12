"""Middleware for extracting forwarded headers from backend-go requests."""
from dataclasses import dataclass

from fastapi import Request


@dataclass
class ForwardedContext:
    """Context extracted from backend-go forwarded request headers."""
    container_id: str | None = None
    user_id: str | None = None


def get_forwarded_context(request: Request) -> ForwardedContext:
    """Extract forwarded context from request headers.

    Backend-go forwards these headers when proxying to ai-python:
    - X-Container-ID: The container/project ID
    - X-User-ID: The authenticated user ID
    """
    return ForwardedContext(
        container_id=request.headers.get("X-Container-ID"),
        user_id=request.headers.get("X-User-ID"),
    )
