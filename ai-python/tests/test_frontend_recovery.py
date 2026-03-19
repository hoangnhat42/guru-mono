"""Tests for FrontendRecoveryService."""

import asyncio
from unittest.mock import AsyncMock, patch

import pytest

from src.recovery.frontend_recovery import FrontendRecoveryService


@pytest.fixture
def backend_client():
    return AsyncMock()


@pytest.fixture
def tool_executor():
    return AsyncMock()


@pytest.fixture
def bus():
    return AsyncMock()


@pytest.fixture
def llm_client():
    return AsyncMock()


@pytest.fixture
def service(backend_client, tool_executor):
    return FrontendRecoveryService(backend_client, tool_executor)


def make_async_gen(tokens: list[str]):
    async def gen(*args, **kwargs):
        for t in tokens:
            yield t
    return gen


@pytest.mark.asyncio
async def test_build_success_no_retry(service, bus, llm_client, backend_client):
    """Frontend build succeeds — no retry needed."""
    backend_client.exec_command.return_value = {"exitCode": 0, "output": ""}

    await service.check_and_fix(
        bus, llm_client, "ctr-1", [], "resp", "tok"
    )

    backend_client.exec_command.assert_awaited_once()
    llm_client.stream_chat.assert_not_called()


@pytest.mark.asyncio
async def test_build_fail_then_fix(service, bus, llm_client, backend_client, tool_executor):
    """Build fails once, LLM fix works, second build succeeds."""
    backend_client.exec_command.side_effect = [
        {"exitCode": 1, "output": "src/App.tsx(5,1): error TS2304: Cannot find name 'Foo'."},
        {"exitCode": 0, "output": ""},
    ]
    backend_client.get_file_content.return_value = "const x = 1;"
    llm_client.stream_chat = make_async_gen(['<guru-write file_path="src/App.tsx">fixed</guru-write>'])

    await service.check_and_fix(
        bus, llm_client, "ctr-1", [], "resp", "tok"
    )

    assert backend_client.exec_command.await_count == 2
    tool_executor.execute_commands.assert_awaited_once()


@pytest.mark.asyncio
async def test_max_retries_reached(service, bus, llm_client, backend_client):
    """Build always fails — stops after MAX_RETRIES."""
    backend_client.exec_command.return_value = {"exitCode": 1, "output": "src/App.tsx(1,1): error TS2304: Cannot find name 'X'."}
    backend_client.get_file_content.return_value = "const x = 1;"
    llm_client.stream_chat = make_async_gen(['<guru-write file_path="src/App.tsx">fixed</guru-write>'])

    await service.check_and_fix(
        bus, llm_client, "ctr-1", [], "resp", "tok"
    )

    # 1 initial check + MAX_RETRIES re-checks after fix attempts
    assert backend_client.exec_command.await_count == 1 + service.MAX_RETRIES


@pytest.mark.asyncio
async def test_positive_ux_messages(service, bus, llm_client, backend_client):
    """Status messages should be positive, never mention 'error'."""
    backend_client.exec_command.side_effect = [
        {"exitCode": 1, "output": "error"},
        {"exitCode": 0, "output": ""},
    ]
    backend_client.get_file_content.return_value = ""
    llm_client.stream_chat = make_async_gen(["fix"])

    await service.check_and_fix(
        bus, llm_client, "ctr-1", [], "resp", "tok"
    )

    status_calls = [c for c in bus.emit.call_args_list if c.args[0] == "status"]
    for call in status_calls:
        msg = call.args[1].message.lower()
        assert "error" not in msg, f"UX message should not contain 'error': {msg}"
