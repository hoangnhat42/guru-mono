"""Tests for BackendGoClient write operations and ToolExecutor."""

import httpx
import pytest
import respx
from unittest.mock import AsyncMock, patch

from src.clients.backend_go import BackendGoClient
from src.tools.models import GuruCommand, ExecResult
from src.tools.executor import ToolExecutor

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


# ------------------------------------------------------------------
# ToolExecutor tests
# ------------------------------------------------------------------


@pytest.fixture
def mock_client():
    client = AsyncMock(spec=BackendGoClient)
    client.write_file.return_value = {"success": True, "message": "written"}
    client.rename_file.return_value = {"success": True}
    client.delete_file.return_value = {"success": True}
    client.add_dependency.return_value = {"success": True, "output": "added"}
    client.exec_command.return_value = {"output": "ok", "exitCode": 0}
    client.start_backend.return_value = {"success": True}
    client.stop_backend.return_value = {"success": True}
    return client


@pytest.fixture
def executor(mock_client):
    return ToolExecutor(client=mock_client)


async def test_execute_single_write(executor, mock_client):
    cmds = [GuruCommand(type="write", file_path="src/App.tsx", content="code")]
    results = await executor.execute_commands(CONTAINER, cmds)
    assert len(results) == 1
    assert results[0].success is True
    mock_client.write_file.assert_called_once_with(
        CONTAINER, "src/App.tsx", "code", ""
    )


async def test_execute_parallel_writes(executor, mock_client):
    cmds = [
        GuruCommand(type="write", file_path="src/a.ts", content="a"),
        GuruCommand(type="write", file_path="src/b.ts", content="b"),
        GuruCommand(type="write", file_path="src/c.ts", content="c"),
    ]
    results = await executor.execute_commands(CONTAINER, cmds)
    assert len(results) == 3
    assert all(r.success for r in results)
    assert mock_client.write_file.call_count == 3


async def test_execute_rename(executor, mock_client):
    cmds = [GuruCommand(type="rename", old_path="old.ts", new_path="new.ts")]
    results = await executor.execute_commands(CONTAINER, cmds)
    assert len(results) == 1
    assert results[0].success is True
    mock_client.rename_file.assert_called_once_with(
        CONTAINER, "old.ts", "new.ts", ""
    )


async def test_execute_delete(executor, mock_client):
    cmds = [GuruCommand(type="delete", file_path="trash.ts")]
    results = await executor.execute_commands(CONTAINER, cmds)
    assert len(results) == 1
    assert results[0].success is True
    mock_client.delete_file.assert_called_once_with(CONTAINER, "trash.ts", "")


async def test_execute_add_dependency_frontend(executor, mock_client):
    cmds = [GuruCommand(type="add-dependency", package="react", scope="frontend")]
    results = await executor.execute_commands(CONTAINER, cmds)
    assert len(results) == 1
    assert results[0].success is True
    mock_client.add_dependency.assert_called_once_with(
        CONTAINER, "react", False, ""
    )


async def test_execute_add_dependency_backend(executor, mock_client):
    cmds = [GuruCommand(type="add-dependency", package="github.com/gin-gonic/gin", scope="backend")]
    results = await executor.execute_commands(CONTAINER, cmds)
    assert len(results) == 1
    assert results[0].success is True
    mock_client.exec_command.assert_called_once_with(
        CONTAINER, "go get github.com/gin-gonic/gin", "backend", ""
    )


async def test_execute_exec(executor, mock_client):
    cmds = [GuruCommand(type="exec", command="npm run build", scope="frontend")]
    results = await executor.execute_commands(CONTAINER, cmds)
    assert len(results) == 1
    assert results[0].success is True
    mock_client.exec_command.assert_called_once_with(
        CONTAINER, "npm run build", "frontend", ""
    )


async def test_execute_db_push(executor, mock_client):
    cmds = [GuruCommand(type="db-push", scope="backend")]
    results = await executor.execute_commands(CONTAINER, cmds)
    assert len(results) == 1
    assert results[0].success is True
    mock_client.stop_backend.assert_called_once()
    mock_client.start_backend.assert_called_once()


async def test_backend_restart_after_backend_writes(executor, mock_client):
    cmds = [GuruCommand(type="write", file_path="backend/main.go", content="package main")]
    results = await executor.execute_commands(CONTAINER, cmds)
    assert len(results) == 1
    mock_client.stop_backend.assert_called_once()
    mock_client.start_backend.assert_called_once()


async def test_no_backend_restart_for_frontend_writes(executor, mock_client):
    cmds = [GuruCommand(type="write", file_path="src/App.tsx", content="code")]
    results = await executor.execute_commands(CONTAINER, cmds)
    assert len(results) == 1
    mock_client.stop_backend.assert_not_called()
    mock_client.start_backend.assert_not_called()


async def test_execute_mixed_commands(executor, mock_client):
    cmds = [
        GuruCommand(type="write", file_path="src/a.ts", content="a"),
        GuruCommand(type="write", file_path="src/b.ts", content="b"),
        GuruCommand(type="exec", command="npm test", scope="frontend"),
        GuruCommand(type="rename", old_path="old.ts", new_path="new.ts"),
    ]
    results = await executor.execute_commands(CONTAINER, cmds)
    assert len(results) == 4
    assert mock_client.write_file.call_count == 2
    mock_client.exec_command.assert_called_once()
    mock_client.rename_file.assert_called_once()


async def test_execute_error_handling(executor, mock_client):
    mock_client.write_file.return_value = {}
    cmds = [GuruCommand(type="write", file_path="src/bad.ts", content="x")]
    results = await executor.execute_commands(CONTAINER, cmds)
    assert len(results) == 1
    assert results[0].success is False
