"""Tests for BuildRecoveryService retry loop."""

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.recovery.build_checker import BuildRecoveryService
from src.events.types import AssistantEventData, StatusEventData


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
    return BuildRecoveryService(backend_client, tool_executor)


# Helper to make stream_chat return an async generator
def make_async_gen(tokens: list[str]):
    async def gen(*args, **kwargs):
        for t in tokens:
            yield t
    return gen


@pytest.mark.asyncio
@patch("src.recovery.build_checker.asyncio.sleep", new_callable=AsyncMock)
async def test_build_success_no_retry(mock_sleep, service, bus, llm_client, backend_client):
    """Build succeeds on first check -- no LLM call, returns immediately."""
    backend_client.exec_command.return_value = {"exitCode": 0, "output": ""}

    await service.attempt_recovery(
        bus, llm_client, "ctr-1", [], "resp", "tok"
    )

    backend_client.exec_command.assert_awaited_once()
    llm_client.stream_chat.assert_not_called()
    mock_sleep.assert_awaited_once_with(3)


@pytest.mark.asyncio
@patch("src.recovery.build_checker.asyncio.sleep", new_callable=AsyncMock)
async def test_build_fail_then_success(mock_sleep, service, bus, llm_client, backend_client, tool_executor):
    """Build fails once, LLM fix applied, second build succeeds."""
    backend_client.exec_command.side_effect = [
        {"exitCode": 1, "output": "undefined: Foo"},
        {"exitCode": 0, "output": ""},
    ]
    llm_client.stream_chat = make_async_gen(["fix code"])

    await service.attempt_recovery(
        bus, llm_client, "ctr-1", [], "resp", "tok"
    )

    assert backend_client.exec_command.await_count == 2
    # Should have emitted fixing_errors status
    status_calls = [
        c for c in bus.emit.call_args_list
        if c.args[0] == "status"
    ]
    assert len(status_calls) >= 1
    assert "fixing_errors" == status_calls[0].args[1].status


@pytest.mark.asyncio
@patch("src.recovery.build_checker.asyncio.sleep", new_callable=AsyncMock)
async def test_max_retries(mock_sleep, service, bus, llm_client, backend_client):
    """Build always fails -- stops after MAX_RETRIES attempts."""
    backend_client.exec_command.return_value = {"exitCode": 1, "output": "error"}
    llm_client.stream_chat = make_async_gen(["attempt fix"])

    await service.attempt_recovery(
        bus, llm_client, "ctr-1", [], "resp", "tok"
    )

    # 2 build checks (attempt 0 and 1), then attempt 2 hits max and returns
    assert backend_client.exec_command.await_count == 2
    # Final status should mention max retries
    last_status = [
        c for c in bus.emit.call_args_list
        if c.args[0] == "status"
    ]
    assert any("retries" in c.args[1].message.lower() for c in last_status)


@pytest.mark.asyncio
@patch("src.recovery.build_checker.asyncio.sleep", new_callable=AsyncMock)
async def test_error_prompt_contains_output(mock_sleep, service, bus, llm_client, backend_client):
    """Error prompt sent to LLM contains the build output text."""
    backend_client.exec_command.side_effect = [
        {"exitCode": 1, "output": "undefined: Foo"},
        {"exitCode": 0, "output": ""},
    ]

    captured_messages = []
    async def capture_gen(messages):
        captured_messages.extend(messages)
        yield "fix"
    llm_client.stream_chat = capture_gen

    await service.attempt_recovery(
        bus, llm_client, "ctr-1", [{"role": "user", "content": "hello"}], "resp", "tok"
    )

    # The error prompt (last user message in recovery_messages) should contain the output
    user_msgs = [m for m in captured_messages if m["role"] == "user"]
    assert any("undefined: Foo" in m["content"] for m in user_msgs)


@pytest.mark.asyncio
@patch("src.recovery.build_checker.asyncio.sleep", new_callable=AsyncMock)
async def test_fix_commands_executed(mock_sleep, service, bus, llm_client, backend_client, tool_executor):
    """Fix response with guru-write tags triggers tool execution."""
    backend_client.exec_command.side_effect = [
        {"exitCode": 1, "output": "error"},
        {"exitCode": 0, "output": ""},
    ]

    fix_content = '<guru-write file_path="backend/main.go">package main</guru-write>'
    llm_client.stream_chat = make_async_gen([fix_content])

    await service.attempt_recovery(
        bus, llm_client, "ctr-1", [], "resp", "tok"
    )

    tool_executor.execute_commands.assert_awaited_once()
    # Verify the commands passed contain the parsed write command
    call_args = tool_executor.execute_commands.call_args
    assert call_args.args[0] == "ctr-1"  # container_id
    assert len(call_args.args[1]) > 0  # commands list not empty
