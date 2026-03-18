"""Tests for the SandboxPlugin (Docker sandbox execution)."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from src.tools.plugins.sandbox import SandboxPlugin


@pytest.fixture
def sandbox_settings():
    """Minimal settings mock with sandbox fields."""
    settings = MagicMock()
    settings.sandbox_image = "python:3.12-slim"
    settings.sandbox_timeout = 30
    settings.sandbox_memory_limit = "256m"
    settings.sandbox_max_output = 10240
    return settings


@pytest.fixture
def mock_container():
    """Pre-configured mock Docker container."""
    container = MagicMock()
    container.short_id = "abc123"
    container.wait.return_value = {"StatusCode": 0}
    container.logs.side_effect = lambda stdout=False, stderr=False: (
        b"hello world" if stdout else b""
    )
    container.remove.return_value = None
    return container


@pytest.fixture
def mock_docker_client(mock_container):
    """Mock DockerClient that returns mock_container on containers.run()."""
    client = MagicMock()
    client.containers.run.return_value = mock_container
    return client


@pytest.fixture
def plugin(sandbox_settings, mock_docker_client):
    """SandboxPlugin with mocked Docker client."""
    p = SandboxPlugin(sandbox_settings)
    p._client = mock_docker_client
    return p


# --- Tests ---


def test_sandbox_plugin_name(sandbox_settings):
    plugin = SandboxPlugin(sandbox_settings)
    assert plugin.name == "sandbox_exec"


def test_sandbox_plugin_description(sandbox_settings):
    plugin = SandboxPlugin(sandbox_settings)
    assert isinstance(plugin.description, str)
    assert len(plugin.description) > 0


async def test_sandbox_execute_success(plugin, mock_container):
    result = await plugin.execute(
        {"code": "print('hello')", "language": "python"}, {}
    )

    assert result.success is True
    assert result.output == "hello world"
    assert result.data["exit_code"] == 0
    assert result.data["language"] == "python"


async def test_sandbox_execute_failure(plugin, mock_container):
    mock_container.wait.return_value = {"StatusCode": 1}
    mock_container.logs.side_effect = lambda stdout=False, stderr=False: (
        b"" if stdout else b"NameError: name 'x' is not defined"
    )

    result = await plugin.execute(
        {"code": "print(x)", "language": "python"}, {}
    )

    assert result.success is False
    assert result.data["exit_code"] == 1
    assert "NameError" in result.data["stderr"]


async def test_sandbox_output_truncation(plugin, mock_container, sandbox_settings):
    # Generate output larger than max_output (10240 bytes)
    big_output = b"A" * 15000
    mock_container.logs.side_effect = lambda stdout=False, stderr=False: (
        big_output if stdout else b""
    )

    result = await plugin.execute(
        {"code": "print('A' * 15000)", "language": "python"}, {}
    )

    assert result.output.endswith("... (truncated)")
    # Truncated output should be max_output bytes of content + the suffix
    content_part = result.output[: -len("\n... (truncated)")]
    assert len(content_part) == sandbox_settings.sandbox_max_output


async def test_sandbox_container_removed_on_success(plugin, mock_container):
    await plugin.execute(
        {"code": "print('ok')", "language": "python"}, {}
    )

    mock_container.remove.assert_called_once_with(force=True)


async def test_sandbox_container_removed_on_failure(plugin, mock_container):
    mock_container.wait.return_value = {"StatusCode": 1}
    mock_container.logs.side_effect = lambda stdout=False, stderr=False: (
        b"" if stdout else b"error"
    )

    await plugin.execute(
        {"code": "raise Exception()", "language": "python"}, {}
    )

    mock_container.remove.assert_called_once_with(force=True)


async def test_sandbox_network_disabled(plugin, mock_docker_client):
    await plugin.execute(
        {"code": "print('hi')", "language": "python"}, {}
    )

    call_kwargs = mock_docker_client.containers.run.call_args
    assert call_kwargs.kwargs.get("network_mode") == "none"


async def test_sandbox_memory_limit_set(plugin, mock_docker_client, sandbox_settings):
    await plugin.execute(
        {"code": "print('hi')", "language": "python"}, {}
    )

    call_kwargs = mock_docker_client.containers.run.call_args
    assert call_kwargs.kwargs.get("mem_limit") == sandbox_settings.sandbox_memory_limit


async def test_sandbox_javascript_uses_node_image(plugin, mock_docker_client):
    await plugin.execute(
        {"code": "console.log('hi')", "language": "javascript"}, {}
    )

    call_kwargs = mock_docker_client.containers.run.call_args
    assert call_kwargs.kwargs.get("image") == "node:20-slim"
    assert call_kwargs.kwargs.get("command") == ["node", "-e", "console.log('hi')"]
