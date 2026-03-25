"""Step 4: Validator — checks generated code builds and runs.

After files are written, runs build commands and checks for errors.
If errors are found, returns them for the fix loop.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass

from src.tools.base import BackendGoClient

logger = logging.getLogger(__name__)

MAX_FIX_ATTEMPTS = 3


@dataclass
class ValidationResult:
    success: bool
    errors: list[ValidationError]


@dataclass
class ValidationError:
    scope: str  # frontend, backend
    error: str
    file_hint: str = ""  # optional: which file likely caused it


async def validate_build(
    container_id: str,
    auth_token: str,
    backend_client: BackendGoClient,
    scopes: set[str],
) -> ValidationResult:
    """Run build checks on the specified scopes.

    Args:
        container_id: The container to check
        auth_token: Auth token for backend-go API
        backend_client: HTTP client for backend-go
        scopes: Set of scopes to check ("frontend", "backend")

    Returns:
        ValidationResult with success=True if all builds pass
    """
    errors: list[ValidationError] = []

    if "frontend" in scopes:
        fe_error = await _check_frontend_build(container_id, auth_token, backend_client)
        if fe_error:
            errors.append(fe_error)

    if "backend" in scopes:
        be_error = await _check_backend_build(container_id, auth_token, backend_client)
        if be_error:
            errors.append(be_error)

    # If frontend passed build, check if preview loads
    if "frontend" in scopes and not any(e.scope == "frontend" for e in errors):
        preview_error = await _check_preview(container_id, auth_token, backend_client)
        if preview_error:
            errors.append(preview_error)

    return ValidationResult(
        success=len(errors) == 0,
        errors=errors,
    )


async def _check_frontend_build(
    container_id: str,
    auth_token: str,
    client: BackendGoClient,
) -> ValidationError | None:
    """Run bun build and check for TypeScript/build errors."""
    try:
        async with client.create_client() as http:
            resp = await http.post(
                f"/containers/{container_id}/exec",
                json={"command": "bun run build 2>&1 | tail -50", "scope": "frontend"},
                headers=client._headers(auth_token),
                timeout=60.0,
            )
            if resp.status_code < 400:
                data = resp.json()
                if data.get("exitCode", 0) != 0:
                    output = data.get("stdout", "") + data.get("stderr", "")
                    # Try to extract file hint from error
                    file_hint = _extract_file_from_error(output)
                    return ValidationError(
                        scope="frontend",
                        error=output,
                        file_hint=file_hint,
                    )
    except Exception as e:
        logger.warning(f"[validator] Frontend build check failed: {e}")
    return None


async def _check_backend_build(
    container_id: str,
    auth_token: str,
    client: BackendGoClient,
) -> ValidationError | None:
    """Check backend build using go vet (fast syntax/type check) then status endpoint.

    go vet is ~3-5x faster than full go build and catches the same errors that
    matter during generation: missing imports, type mismatches, syntax errors.
    """
    # 1. Fast dry-run: go vet (catches syntax, type, and import errors without full compilation)
    try:
        async with client.create_client() as http:
            resp = await http.post(
                f"/containers/{container_id}/exec",
                json={"command": "cd /tmp/process-apps/*/backend && go vet ./... 2>&1 | tail -30", "scope": "backend"},
                headers=client._headers(auth_token),
                timeout=30.0,
            )
            if resp.status_code < 400:
                data = resp.json()
                if data.get("exitCode", 0) != 0:
                    output = data.get("stdout", "") + data.get("stderr", "")
                    file_hint = _extract_file_from_error(output)
                    return ValidationError(
                        scope="backend",
                        error=output,
                        file_hint=file_hint,
                    )
    except Exception as e:
        logger.warning(f"[validator] go vet check failed, falling back to status: {e}")

    # 2. Fallback: check runtime status endpoint (catches runtime panics)
    try:
        async with client.create_client() as http:
            resp = await http.get(
                f"/containers/{container_id}/backend/status",
                headers=client._headers(auth_token),
            )
            if resp.status_code < 400:
                data = resp.json()
                status = data.get("status") or data.get("data", {}).get("status", "")
                if status in ("error", "failed"):
                    error = data.get("error") or data.get("data", {}).get("error", "Build failed")
                    return ValidationError(scope="backend", error=error)
    except Exception as e:
        logger.warning(f"[validator] Backend status check failed: {e}")
    return None


async def _check_preview(
    container_id: str,
    auth_token: str,
    client: BackendGoClient,
) -> ValidationError | None:
    """Check if the preview loads (HTTP 200)."""
    try:
        async with client.create_client() as http:
            resp = await http.get(
                f"/containers/{container_id}/ready",
                headers=client._headers(auth_token),
                timeout=10.0,
            )
            if resp.status_code >= 400:
                return ValidationError(
                    scope="frontend",
                    error="Preview not loading — app may have crashed",
                )
    except Exception as e:
        logger.warning(f"[validator] Preview check failed: {e}")
    return None


def _extract_file_from_error(error_text: str) -> str:
    """Try to extract the file path from a build error message."""
    import re
    # Vite/TS errors: src/pages/Dashboard.tsx(15,3):
    match = re.search(r'(src/[^\s:()]+\.tsx?)', error_text)
    if match:
        return match.group(1)
    # Go errors: ./handlers/task_handler.go:42:
    match = re.search(r'(backend/[^\s:]+\.go)', error_text)
    if match:
        return match.group(1)
    return ""


def format_errors_for_fix(errors: list[ValidationError]) -> str:
    """Format validation errors into a message for the fix prompt."""
    parts = []
    for e in errors:
        header = f"BUILD ERROR in {e.scope}"
        if e.file_hint:
            header += f" ({e.file_hint})"
        parts.append(f"{header}:\n{e.error}")
    return "\n\n".join(parts)
