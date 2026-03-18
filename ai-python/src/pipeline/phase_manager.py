"""Phase pipeline manager -- handles phase creation, completion, and advancement."""

from __future__ import annotations

import structlog

from src.clients.backend_go import BackendGoClient
from src.events.bus import ConversationEventBus
from src.events.types import PhaseUpdateEventData
from src.tools.models import PhasePlanEntry, PhaseTransition

logger = structlog.get_logger()


class PhaseManager:
    """Manages phase lifecycle: creation, completion, and state transitions.

    Uses BackendGoClient to persist phase state and ConversationEventBus
    to notify the frontend of phase changes via SSE events.
    """

    def __init__(self, backend_client: BackendGoClient) -> None:
        self._backend = backend_client

    async def create_phases(
        self,
        bus: ConversationEventBus,
        container_id: str,
        phase_plan: list[PhasePlanEntry],
        auth_token: str,
    ) -> None:
        """Create phases via backend-go POST API and emit plan_created event."""
        if not phase_plan:
            return

        phases_payload = [
            {"key": p.key, "label": p.label, "autoAdvance": p.auto_advance}
            for p in phase_plan
        ]
        await self._backend.create_phases(container_id, phases_payload, auth_token)
        await bus.emit(
            "phase_update", PhaseUpdateEventData(action="plan_created")
        )
        logger.info(
            "phase_plan_created",
            container_id=container_id,
            phases=len(phase_plan),
        )

    async def handle_transition(
        self,
        bus: ConversationEventBus,
        container_id: str,
        transition: PhaseTransition,
        auth_token: str,
    ) -> None:
        """Handle a single phase transition (complete or start)."""
        if transition.type == "complete":
            await self._handle_complete(bus, container_id, transition, auth_token)
        elif transition.type == "start":
            await bus.emit(
                "phase_update",
                PhaseUpdateEventData(action="phase_started", key=transition.key),
            )
            logger.info(
                "phase_started",
                container_id=container_id,
                key=transition.key,
            )

    async def _handle_complete(
        self,
        bus: ConversationEventBus,
        container_id: str,
        transition: PhaseTransition,
        auth_token: str,
    ) -> None:
        """Complete a phase. Auto-advance phases complete via API; manual ones emit phase_ready."""
        # Fetch current phases to check auto_advance
        phases = await self._backend.get_phases(container_id, auth_token)
        phase_info = next(
            (p for p in phases if p.get("key") == transition.key), None
        )
        auto_advance = (
            phase_info.get("autoAdvance", False) if phase_info else False
        )

        if auto_advance:
            await self._backend.complete_phase(
                container_id, transition.key, transition.summary, auth_token
            )
            await bus.emit(
                "phase_update",
                PhaseUpdateEventData(
                    action="phase_completed", key=transition.key
                ),
            )
            logger.info(
                "phase_completed",
                container_id=container_id,
                key=transition.key,
            )
        else:
            await bus.emit(
                "phase_update",
                PhaseUpdateEventData(
                    action="phase_ready",
                    key=transition.key,
                    summary=transition.summary,
                ),
            )
            logger.info(
                "phase_ready",
                container_id=container_id,
                key=transition.key,
            )
