"""Tests for BackendGoClient write operations and ToolExecutor."""

import httpx
import pytest
import respx

from src.clients.backend_go import BackendGoClient

BASE_URL = "http://backend-go:9933"
CONTAINER = "test-container-123"


@pytest.fixture
def backend_client():
    client = httpx.AsyncClient()
    return BackendGoClient(http_client=client, base_url=BASE_URL)


# ------------------------------------------------------------------
# BackendGoClient write operations
# ------------------------------------------------------------------


@respx.mock
async def test_write_file(backend_client):
    respx.put(f"{BASE_URL}/containers/{CONTAINER}/files").mock(
        return_value=httpx.Response(200, json={"success": True, "message": "written"})
    )
    result = await backend_client.write_file(CONTAINER, "src/index.ts", "const x = 1;")
    assert result == {"success": True, "message": "written"}


@respx.mock
async def test_rename_file(backend_client):
    respx.put(f"{BASE_URL}/containers/{CONTAINER}/files/rename").mock(
        return_value=httpx.Response(200, json={"success": True})
    )
    result = await backend_client.rename_file(CONTAINER, "old.ts", "new.ts")
    assert result == {"success": True}


@respx.mock
async def test_delete_file(backend_client):
    respx.delete(f"{BASE_URL}/containers/{CONTAINER}/files").mock(
        return_value=httpx.Response(200, json={"success": True})
    )
    result = await backend_client.delete_file(CONTAINER, "old.ts")
    assert result == {"success": True}


@respx.mock
async def test_add_dependency(backend_client):
    respx.post(f"{BASE_URL}/containers/{CONTAINER}/dependencies").mock(
        return_value=httpx.Response(200, json={"success": True, "output": "added react"})
    )
    result = await backend_client.add_dependency(CONTAINER, "react")
    assert result == {"success": True, "output": "added react"}


@respx.mock
async def test_exec_command(backend_client):
    respx.post(f"{BASE_URL}/containers/{CONTAINER}/exec").mock(
        return_value=httpx.Response(
            200, json={"output": "hello", "exitCode": 0}
        )
    )
    result = await backend_client.exec_command(CONTAINER, "echo hello", "backend")
    assert result == {"output": "hello", "exitCode": 0}


@respx.mock
async def test_start_backend(backend_client):
    respx.post(f"{BASE_URL}/containers/{CONTAINER}/backend/start").mock(
        return_value=httpx.Response(200, json={"success": True})
    )
    result = await backend_client.start_backend(CONTAINER)
    assert result == {"success": True}


@respx.mock
async def test_stop_backend(backend_client):
    respx.post(f"{BASE_URL}/containers/{CONTAINER}/backend/stop").mock(
        return_value=httpx.Response(200, json={"success": True})
    )
    result = await backend_client.stop_backend(CONTAINER)
    assert result == {"success": True}


@respx.mock
async def test_write_file_error(backend_client):
    respx.put(f"{BASE_URL}/containers/{CONTAINER}/files").mock(
        return_value=httpx.Response(500, json={"error": "internal"})
    )
    result = await backend_client.write_file(CONTAINER, "src/index.ts", "code")
    assert result == {}
