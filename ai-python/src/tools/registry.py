"""Tool plugin registry for per-agent tool resolution."""

from __future__ import annotations

from typing import TYPE_CHECKING

from src.tools.plugin import ToolPlugin

if TYPE_CHECKING:
    from src.agents.config import AgentConfig


class ToolRegistry:
    """Registry that stores tool plugins and resolves per-agent tool sets.

    Plugins are registered by name and can be looked up individually or
    filtered by an agent's declared tool list.
    """

    def __init__(self) -> None:
        self._plugins: dict[str, ToolPlugin] = {}

    def register(self, plugin: ToolPlugin) -> None:
        """Register a tool plugin by its name."""
        self._plugins[plugin.name] = plugin

    def get(self, name: str) -> ToolPlugin | None:
        """Look up a plugin by name. Returns None if not found."""
        return self._plugins.get(name)

    def list_for_agent(self, agent_config: AgentConfig) -> list[ToolPlugin]:
        """Return only the plugins that match the agent's tools tuple."""
        return [
            self._plugins[name]
            for name in agent_config.tools
            if name in self._plugins
        ]

    def list_all(self) -> list[str]:
        """Return all registered plugin names."""
        return list(self._plugins.keys())
