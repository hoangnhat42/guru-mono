"""Tests for ToolPlugin ABC, ToolResult, ToolRegistry, FilesystemPlugin, and ExecPlugin."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest

from src.agents.config import AgentConfig
from src.tools.plugin import ToolPlugin, ToolResult
from src.tools.registry import ToolRegistry
from src.tools.plugins.filesystem import FilesystemPlugin
from src.tools.plugins.exec import ExecPlugin


# ---------------------------------------------------------------------------
# ToolPlugin ABC tests
# ---------------------------------------------------------------------------


class TestToolPlugin:
    def test_cannot_instantiate_abc(self):
        """ToolPlugin is abstract -- cannot instantiate directly."""
        with pytest.raises(TypeError):
            ToolPlugin()

    def test_concrete_subclass_works(self):
        """A concrete subclass implementing all methods can be instantiated."""

        class DummyPlugin(ToolPlugin):
            @property
            def name(self) -> str:
                return "dummy"

            @property
            def description(self) -> str:
                return "A dummy plugin"

            async def execute(self, params: dict, context: dict) -> ToolResult:
                return ToolResult(success=True, output="done")

        plugin = DummyPlugin()
        assert plugin.name == "dummy"
        assert plugin.description == "A dummy plugin"


# ---------------------------------------------------------------------------
# ToolResult tests
# ---------------------------------------------------------------------------


class TestToolResult:
    def test_fields(self):
        """ToolResult has success, output, and optional data fields."""
        r = ToolResult(success=True, output="ok", data={"key": "val"})
        assert r.success is True
        assert r.output == "ok"
        assert r.data == {"key": "val"}

    def test_data_defaults_to_none(self):
        """ToolResult.data defaults to None."""
        r = ToolResult(success=True, output="ok")
        assert r.data is None


# ---------------------------------------------------------------------------
# ToolRegistry tests
# ---------------------------------------------------------------------------


def _make_dummy_plugin(name: str) -> ToolPlugin:
    """Create a mock ToolPlugin with the given name."""
    plugin = MagicMock(spec=ToolPlugin)
    plugin.name = name
    return plugin


def _make_agent_config(tools: tuple[str, ...]) -> AgentConfig:
    return AgentConfig(
        name="test",
        display_name="Test",
        system_prompt="",
        model="test/model",
        tools=tools,
    )


class TestToolRegistry:
    def test_register_stores_plugin(self):
        """register(plugin) stores plugin retrievable by name."""
        registry = ToolRegistry()
        plugin = _make_dummy_plugin("write_file")
        registry.register(plugin)
        assert registry.get("write_file") is plugin

    def test_get_returns_none_for_missing(self):
        """get('nonexistent') returns None."""
        registry = ToolRegistry()
        assert registry.get("nonexistent") is None

    def test_list_for_agent(self):
        """list_for_agent returns only plugins matching agent's tools tuple."""
        registry = ToolRegistry()
        wf = _make_dummy_plugin("write_file")
        ec = _make_dummy_plugin("exec_command")
        ad = _make_dummy_plugin("add_dependency")
        registry.register(wf)
        registry.register(ec)
        registry.register(ad)

        agent = _make_agent_config(tools=("write_file", "exec_command"))
        result = registry.list_for_agent(agent)
        assert len(result) == 2
        names = {p.name for p in result}
        assert names == {"write_file", "exec_command"}

    def test_list_all(self):
        """list_all returns all registered plugin names."""
        registry = ToolRegistry()
        registry.register(_make_dummy_plugin("write_file"))
        registry.register(_make_dummy_plugin("exec_command"))
        assert sorted(registry.list_all()) == ["exec_command", "write_file"]


# ---------------------------------------------------------------------------
# FilesystemPlugin tests
# ---------------------------------------------------------------------------


class TestFilesystemPlugin:
    def test_name(self):
        """FilesystemPlugin.name == 'write_file'."""
        executor = MagicMock()
        plugin = FilesystemPlugin(executor)
        assert plugin.name == "write_file"

    @pytest.mark.asyncio
    async def test_execute_calls_executor(self):
        """execute calls ToolExecutor._execute_write and returns ToolResult."""
        executor = MagicMock()
        # Mock _execute_write as async
        from src.tools.models import ExecResult
        executor._execute_write = AsyncMock(return_value=ExecResult(
            command="write test.py",
            scope="frontend",
            output="written",
            exit_code=0,
            success=True,
        ))

        plugin = FilesystemPlugin(executor)
        result = await plugin.execute(
            params={"file_path": "test.py", "content": "print('hi')"},
            context={"container_id": "c1", "auth_token": "tok"},
        )
        assert isinstance(result, ToolResult)
        assert result.success is True
        executor._execute_write.assert_awaited_once()


# ---------------------------------------------------------------------------
# ExecPlugin tests
# ---------------------------------------------------------------------------


class TestExecPlugin:
    def test_name(self):
        """ExecPlugin.name == 'exec_command'."""
        executor = MagicMock()
        plugin = ExecPlugin(executor)
        assert plugin.name == "exec_command"

    @pytest.mark.asyncio
    async def test_execute_calls_executor(self):
        """execute calls ToolExecutor._execute_command and returns ToolResult."""
        executor = MagicMock()
        from src.tools.models import ExecResult
        executor._execute_command = AsyncMock(return_value=ExecResult(
            command="exec ls",
            scope="backend",
            output="file1\nfile2",
            exit_code=0,
            success=True,
        ))

        plugin = ExecPlugin(executor)
        result = await plugin.execute(
            params={"command": "ls", "scope": "backend"},
            context={"container_id": "c1", "auth_token": "tok"},
        )
        assert isinstance(result, ToolResult)
        assert result.success is True
        executor._execute_command.assert_awaited_once()
