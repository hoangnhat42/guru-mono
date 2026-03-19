"""Formal state machine for project generation lifecycle.

Extends the existing phase system with:
- Explicit state definitions with entry/exit conditions
- User approval gates at key transitions
- State persistence per container
- Rollback on failure
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Any

import structlog

from src.clients.backend_go import BackendGoClient
from src.events.bus import ConversationEventBus
from src.events.types import StatusEventData

logger = structlog.get_logger()


class ProjectState(str, Enum):
    """Project generation lifecycle states."""
    DRAFT_SPEC = "draft_spec"
    CONFIRMED_SPEC = "confirmed_spec"
    SCHEMA_READY = "schema_ready"
    FE_GENERATING = "fe_generating"
    FE_READY = "fe_ready"
    BE_GENERATING = "be_generating"
    BE_READY = "be_ready"
    INTEGRATING = "integrating"
    VALIDATED = "validated"
    DEPLOYED = "deployed"


@dataclass
class StateDefinition:
    """Definition of a single state."""
    state: ProjectState
    requires_approval: bool = False  # user must approve before entering next state
    auto_advance: bool = False  # automatically advance to next state when conditions met
    description: str = ""


# State definitions with their properties
STATE_DEFINITIONS: dict[ProjectState, StateDefinition] = {
    ProjectState.DRAFT_SPEC: StateDefinition(
        state=ProjectState.DRAFT_SPEC,
        requires_approval=False,
        auto_advance=False,
        description="User describes app, BA agent refines requirements",
    ),
    ProjectState.CONFIRMED_SPEC: StateDefinition(
        state=ProjectState.CONFIRMED_SPEC,
        requires_approval=True,  # User must approve the IR/spec
        auto_advance=True,  # Auto-advance to schema generation after approval
        description="IR JSON is locked, user confirmed the plan",
    ),
    ProjectState.SCHEMA_READY: StateDefinition(
        state=ProjectState.SCHEMA_READY,
        requires_approval=True,  # User reviews schema before code gen
        auto_advance=False,
        description="DB schema + API contract generated from IR",
    ),
    ProjectState.FE_GENERATING: StateDefinition(
        state=ProjectState.FE_GENERATING,
        requires_approval=False,
        auto_advance=True,  # Auto-advance on build success
        description="Frontend code being generated",
    ),
    ProjectState.FE_READY: StateDefinition(
        state=ProjectState.FE_READY,
        requires_approval=False,
        auto_advance=False,  # User triggers backend generation
        description="Frontend builds and runs",
    ),
    ProjectState.BE_GENERATING: StateDefinition(
        state=ProjectState.BE_GENERATING,
        requires_approval=False,
        auto_advance=True,
        description="Backend code being generated",
    ),
    ProjectState.BE_READY: StateDefinition(
        state=ProjectState.BE_READY,
        requires_approval=False,
        auto_advance=True,
        description="Backend builds and runs",
    ),
    ProjectState.INTEGRATING: StateDefinition(
        state=ProjectState.INTEGRATING,
        requires_approval=False,
        auto_advance=True,
        description="FE↔BE integration check",
    ),
    ProjectState.VALIDATED: StateDefinition(
        state=ProjectState.VALIDATED,
        requires_approval=False,
        auto_advance=False,  # User triggers deployment
        description="All checks pass",
    ),
    ProjectState.DEPLOYED: StateDefinition(
        state=ProjectState.DEPLOYED,
        requires_approval=False,
        auto_advance=False,
        description="Application deployed",
    ),
}

# Valid transitions (from → [to])
VALID_TRANSITIONS: dict[ProjectState, list[ProjectState]] = {
    ProjectState.DRAFT_SPEC: [ProjectState.CONFIRMED_SPEC],
    ProjectState.CONFIRMED_SPEC: [ProjectState.SCHEMA_READY, ProjectState.DRAFT_SPEC],
    ProjectState.SCHEMA_READY: [ProjectState.FE_GENERATING, ProjectState.DRAFT_SPEC],
    ProjectState.FE_GENERATING: [ProjectState.FE_READY, ProjectState.FE_GENERATING],  # retry
    ProjectState.FE_READY: [ProjectState.BE_GENERATING, ProjectState.DEPLOYED],  # skip BE
    ProjectState.BE_GENERATING: [ProjectState.BE_READY, ProjectState.BE_GENERATING],  # retry
    ProjectState.BE_READY: [ProjectState.INTEGRATING],
    ProjectState.INTEGRATING: [ProjectState.VALIDATED, ProjectState.FE_GENERATING],  # rollback
    ProjectState.VALIDATED: [ProjectState.DEPLOYED, ProjectState.DRAFT_SPEC],  # restart
    ProjectState.DEPLOYED: [ProjectState.DRAFT_SPEC],  # new iteration
}

# Map existing phase keys to states
PHASE_TO_STATE: dict[str, ProjectState] = {
    "ba": ProjectState.DRAFT_SPEC,
    "design_frontend": ProjectState.FE_GENERATING,
    "backend": ProjectState.BE_GENERATING,
    "testing": ProjectState.INTEGRATING,
    "deploy": ProjectState.DEPLOYED,
}

STATE_TO_PHASE: dict[ProjectState, str] = {v: k for k, v in PHASE_TO_STATE.items()}


@dataclass
class StateTransitionResult:
    """Result of a state transition attempt."""
    success: bool
    from_state: ProjectState
    to_state: ProjectState
    requires_approval: bool = False
    error: str = ""


class ProjectStateMachine:
    """Formal state machine for project generation lifecycle.

    Stores state per container via BackendGoClient.
    Integrates with existing phase system for backward compatibility.
    """

    STATE_FILE = ".guru/project_state.json"

    def __init__(self, backend_client: BackendGoClient) -> None:
        self._backend = backend_client
        # In-memory cache of current state per container
        self._states: dict[str, ProjectState] = {}

    async def get_current_state(
        self,
        container_id: str,
        auth_token: str = "",
    ) -> ProjectState:
        """Get the current state for a container."""
        if container_id in self._states:
            return self._states[container_id]

        # Try to load from container
        import json
        content = await self._backend.get_file_content(
            container_id, self.STATE_FILE, auth_token
        )
        if content:
            try:
                data = json.loads(content)
                state = ProjectState(data.get("state", "draft_spec"))
                self._states[container_id] = state
                return state
            except (json.JSONDecodeError, ValueError):
                pass

        # Default: draft_spec
        self._states[container_id] = ProjectState.DRAFT_SPEC
        return ProjectState.DRAFT_SPEC

    async def can_transition(
        self,
        container_id: str,
        to_state: ProjectState,
        auth_token: str = "",
    ) -> tuple[bool, str]:
        """Check if transition to target state is valid."""
        current = await self.get_current_state(container_id, auth_token)

        valid_targets = VALID_TRANSITIONS.get(current, [])
        if to_state not in valid_targets:
            return False, f"Cannot transition from {current.value} to {to_state.value}"

        return True, ""

    async def transition(
        self,
        container_id: str,
        to_state: ProjectState,
        auth_token: str = "",
    ) -> StateTransitionResult:
        """Attempt to transition to a new state."""
        current = await self.get_current_state(container_id, auth_token)

        can, error = await self.can_transition(container_id, to_state, auth_token)
        if not can:
            return StateTransitionResult(
                success=False, from_state=current, to_state=to_state, error=error
            )

        # Check if target state requires approval
        target_def = STATE_DEFINITIONS.get(to_state)
        requires_approval = target_def.requires_approval if target_def else False

        # Persist state
        await self._persist_state(container_id, to_state, auth_token)
        self._states[container_id] = to_state

        logger.info(
            "state_transition",
            container_id=container_id,
            from_state=current.value,
            to_state=to_state.value,
            requires_approval=requires_approval,
        )

        return StateTransitionResult(
            success=True,
            from_state=current,
            to_state=to_state,
            requires_approval=requires_approval,
        )

    async def handle_approval(
        self,
        container_id: str,
        approved: bool,
        auth_token: str = "",
    ) -> StateTransitionResult:
        """Handle user approval/rejection at an approval gate.

        If approved: advance to next state.
        If rejected: rollback to DRAFT_SPEC for revision.
        """
        current = await self.get_current_state(container_id, auth_token)
        target_def = STATE_DEFINITIONS.get(current)

        if not target_def or not target_def.requires_approval:
            return StateTransitionResult(
                success=False, from_state=current, to_state=current,
                error=f"State {current.value} does not require approval",
            )

        if approved:
            # Advance to next valid state
            valid_targets = VALID_TRANSITIONS.get(current, [])
            if valid_targets:
                return await self.transition(container_id, valid_targets[0], auth_token)
            return StateTransitionResult(
                success=False, from_state=current, to_state=current,
                error="No valid transition after approval",
            )
        else:
            # Rollback to DRAFT_SPEC
            return await self.transition(container_id, ProjectState.DRAFT_SPEC, auth_token)

    def map_phase_to_state(self, phase_key: str) -> ProjectState | None:
        """Map an existing phase key to a project state."""
        return PHASE_TO_STATE.get(phase_key)

    async def _persist_state(
        self,
        container_id: str,
        state: ProjectState,
        auth_token: str = "",
    ) -> None:
        """Write state to container file."""
        import json
        data = json.dumps({
            "state": state.value,
            "description": STATE_DEFINITIONS.get(state, StateDefinition(state=state)).description,
        })
        await self._backend.write_file(container_id, self.STATE_FILE, data, auth_token)
