"""Data models for guru-tag parsing and tool execution."""

from dataclasses import dataclass, field


@dataclass
class GuruCommand:
    """A parsed guru-tag command extracted from an LLM response."""

    type: str  # "write", "rename", "delete", "add-dependency", "db-push", "exec"
    file_path: str = ""
    content: str = ""
    old_path: str = ""
    new_path: str = ""
    package: str = ""
    scope: str = ""  # "frontend" or "backend"
    command: str = ""  # for "exec" type


@dataclass
class ProcessedResponse:
    """Result of parsing guru-tags from an LLM response."""

    cleaned_content: str
    commands: list[GuruCommand] = field(default_factory=list)
    has_commands: bool = False
    phase_plan: list["PhasePlanEntry"] = field(default_factory=list)
    phase_transitions: list["PhaseTransition"] = field(default_factory=list)
    has_phase_plan: bool = False
    ir_json: str = ""  # Raw JSON from <guru-ir> tag
    has_ir: bool = False


@dataclass
class ExecResult:
    """Result of executing a single guru command."""

    command: str
    scope: str
    output: str
    exit_code: int = 0
    success: bool = True


@dataclass
class PhasePlanEntry:
    """A single phase in a guru-phase-plan tag."""

    key: str
    label: str
    auto_advance: bool


@dataclass
class PhaseTransition:
    """A phase transition parsed from guru-phase-complete or guru-phase-start tags."""

    type: str  # "complete" or "start"
    key: str
    summary: str = ""
