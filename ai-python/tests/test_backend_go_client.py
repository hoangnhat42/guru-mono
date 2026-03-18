"""Tests for BackendGoClient."""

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
# get_file_tree
# ------------------------------------------------------------------


@respx.mock
async def test_get_file_tree_success(backend_client):
    tree = [{"name": "src", "type": "dir"}, {"name": "index.ts", "type": "file"}]
    respx.get(f"{BASE_URL}/containers/{CONTAINER}/file-tree").mock(
        return_value=httpx.Response(200, json={"data": tree})
    )
    result = await backend_client.get_file_tree(CONTAINER)
    assert result == tree


@respx.mock
async def test_get_file_tree_error(backend_client):
    respx.get(f"{BASE_URL}/containers/{CONTAINER}/file-tree").mock(
        return_value=httpx.Response(500, json={"error": "internal"})
    )
    result = await backend_client.get_file_tree(CONTAINER)
    assert result == []


# ------------------------------------------------------------------
# get_file_content
# ------------------------------------------------------------------


@respx.mock
async def test_get_file_content_success(backend_client):
    respx.get(f"{BASE_URL}/containers/{CONTAINER}/file").mock(
        return_value=httpx.Response(
            200, json={"data": {"content": "const x = 1;"}}
        )
    )
    result = await backend_client.get_file_content(CONTAINER, "src/index.ts")
    assert result == "const x = 1;"


@respx.mock
async def test_get_file_content_not_found(backend_client):
    respx.get(f"{BASE_URL}/containers/{CONTAINER}/file").mock(
        return_value=httpx.Response(404, json={"error": "not found"})
    )
    result = await backend_client.get_file_content(CONTAINER, "missing.ts")
    assert result == ""


# ------------------------------------------------------------------
# get_backend_status
# ------------------------------------------------------------------


@respx.mock
async def test_get_backend_status_success(backend_client):
    status = {"status": "running", "port": 3000}
    respx.get(f"{BASE_URL}/containers/{CONTAINER}/backend/status").mock(
        return_value=httpx.Response(200, json={"data": status})
    )
    result = await backend_client.get_backend_status(CONTAINER)
    assert result == status


@respx.mock
async def test_get_backend_status_error(backend_client):
    respx.get(f"{BASE_URL}/containers/{CONTAINER}/backend/status").mock(
        return_value=httpx.Response(503, json={"error": "unavailable"})
    )
    result = await backend_client.get_backend_status(CONTAINER)
    assert result == {}


# ------------------------------------------------------------------
# get_phases
# ------------------------------------------------------------------


@respx.mock
async def test_get_phases_success(backend_client):
    phases = [{"id": 1, "name": "init"}, {"id": 2, "name": "build"}]
    respx.get(f"{BASE_URL}/containers/{CONTAINER}/phases").mock(
        return_value=httpx.Response(200, json={"data": phases})
    )
    result = await backend_client.get_phases(CONTAINER)
    assert result == phases


@respx.mock
async def test_get_phases_error(backend_client):
    respx.get(f"{BASE_URL}/containers/{CONTAINER}/phases").mock(
        return_value=httpx.Response(500, json={"error": "internal"})
    )
    result = await backend_client.get_phases(CONTAINER)
    assert result == []


# ------------------------------------------------------------------
# get_documents
# ------------------------------------------------------------------


@respx.mock
async def test_get_documents_success(backend_client):
    docs = [{"id": "d1", "title": "README"}]
    respx.get(f"{BASE_URL}/containers/{CONTAINER}/documents").mock(
        return_value=httpx.Response(200, json={"data": docs})
    )
    result = await backend_client.get_documents(CONTAINER)
    assert result == docs


@respx.mock
async def test_get_documents_error(backend_client):
    respx.get(f"{BASE_URL}/containers/{CONTAINER}/documents").mock(
        return_value=httpx.Response(500, json={"error": "internal"})
    )
    result = await backend_client.get_documents(CONTAINER)
    assert result == []


# ------------------------------------------------------------------
# Auth token forwarding
# ------------------------------------------------------------------


@respx.mock
async def test_auth_token_forwarded(backend_client):
    route = respx.get(f"{BASE_URL}/containers/{CONTAINER}/file-tree").mock(
        return_value=httpx.Response(200, json={"data": []})
    )
    await backend_client.get_file_tree(CONTAINER, auth_token="my-jwt-token")
    assert route.calls[0].request.headers["authorization"] == "Bearer my-jwt-token"


@respx.mock
async def test_no_auth_header_when_empty(backend_client):
    route = respx.get(f"{BASE_URL}/containers/{CONTAINER}/file-tree").mock(
        return_value=httpx.Response(200, json={"data": []})
    )
    await backend_client.get_file_tree(CONTAINER, auth_token="")
    assert "authorization" not in route.calls[0].request.headers
