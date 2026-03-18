"""Base tool plugin interface for the multi-agent system."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass


@dataclass
class ToolResult:
    """Result of a tool plugin execution."""

    success: bool
    output: str
    data: dict | None = None


class ToolPlugin(ABC):
    """Abstract base class for tool plugins.

    Each plugin wraps a specific capability (file writes, command execution,
    dependency management, etc.) behind a uniform interface that the agent
    orchestrator can invoke.
    """

    @property
    @abstractmethod
    def name(self) -> str:
        """Unique tool name used in AgentConfig.tools tuples."""
        ...

    @property
    @abstractmethod
    def description(self) -> str:
        """Human-readable description of the tool's capability."""
        ...

    @abstractmethod
    async def execute(self, params: dict, context: dict) -> ToolResult:
        """Execute the tool with the given parameters and execution context.

        Args:
            params: Tool-specific parameters (e.g. file_path, content, command).
            context: Execution context (e.g. container_id, auth_token).

        Returns:
            ToolResult with success status, output text, and optional data.
        """
        ...
