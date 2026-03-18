"""Agent configuration types and factory for the multi-agent system."""

from __future__ import annotations

from dataclasses import dataclass

from src.agents.prompts.architect import ARCHITECT_SYSTEM_PROMPT
from src.agents.prompts.engineer import ENGINEER_SYSTEM_PROMPT
from src.agents.prompts.pm import PM_SYSTEM_PROMPT
from src.config import Settings


@dataclass(frozen=True)
class AgentConfig:
    """Immutable configuration for a single agent role.

    Frozen to prevent accidental mutation after construction.
    """

    name: str
    display_name: str
    system_prompt: str
    model: str
    temperature: float = 0.7
    tools: tuple[str, ...] = ()
    max_turns: int = 1
    stream_to_client: bool = True


def build_agent_configs(settings: Settings) -> dict[str, AgentConfig]:
    """Build agent configurations from application settings.

    Per-agent model fields fall back to ``settings.openrouter_model``
    when left empty.
    """
    return {
        "pm": AgentConfig(
            name="pm",
            display_name="Product Manager",
            system_prompt=PM_SYSTEM_PROMPT,
            model=settings.pm_model or settings.openrouter_model,
            temperature=0.7,
            tools=(),
            max_turns=1,
        ),
        "architect": AgentConfig(
            name="architect",
            display_name="System Architect",
            system_prompt=ARCHITECT_SYSTEM_PROMPT,
            model=settings.architect_model or settings.openrouter_model,
            temperature=0.7,
            tools=(),
            max_turns=1,
        ),
        "engineer": AgentConfig(
            name="engineer",
            display_name="Software Engineer",
            system_prompt=ENGINEER_SYSTEM_PROMPT,
            model=settings.engineer_model or settings.openrouter_model,
            temperature=0.7,
            tools=("write_file", "exec_command", "add_dependency"),
            max_turns=3,
        ),
    }
