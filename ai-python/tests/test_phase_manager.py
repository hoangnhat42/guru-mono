"""Tests for PhaseManager phase creation and transition handling."""

from unittest.mock import AsyncMock

import pytest

from src.pipeline.phase_manager import PhaseManager
from src.events.types import PhaseUpdateEventData
from src.tools.models import PhasePlanEntry, PhaseTransition


@pytest.fixture
def backend_client():
    return AsyncMock()


@pytest.fixture
def bus():
    return AsyncMock()


@pytest.fixture
def manager(backend_client):
    return PhaseManager(backend_client)


@pytest.mark.asyncio
async def test_create_phases(manager, bus, backend_client):
    """create_phases calls backend with correct payload and emits plan_created."""
    plan = [
        PhasePlanEntry(key="setup", label="Setup", auto_advance=True),
        PhasePlanEntry(key="dev", label="Development", auto_advance=False),
    ]

    await manager.create_phases(bus, "ctr-1", plan, "tok")

    backend_client.create_phases.assert_awaited_once_with(
        "ctr-1",
        [
            {"key": "setup", "label": "Setup", "autoAdvance": True},
            {"key": "dev", "label": "Development", "autoAdvance": False},
        ],
        "tok",
    )
    # Should emit plan_created event
    bus.emit.assert_awaited_once()
    call_args = bus.emit.call_args
    assert call_args.args[0] == "phase_update"
    assert call_args.args[1].action == "plan_created"


@pytest.mark.asyncio
async def test_create_phases_empty(manager, bus, backend_client):
    """Empty phase list does nothing -- no API call, no event."""
    await manager.create_phases(bus, "ctr-1", [], "tok")

    backend_client.create_phases.assert_not_called()
    bus.emit.assert_not_called()


@pytest.mark.asyncio
async def test_auto_advance_complete(manager, bus, backend_client):
    """Phase with autoAdvance=True triggers complete_phase API and phase_completed event."""
    backend_client.get_phases.return_value = [
        {"key": "setup", "autoAdvance": True},
    ]

    transition = PhaseTransition(type="complete", key="setup", summary="Done setup")

    await manager.handle_transition(bus, "ctr-1", transition, "tok")

    backend_client.complete_phase.assert_awaited_once_with(
        "ctr-1", "setup", "Done setup", "tok"
    )
    phase_update_calls = [
        c for c in bus.emit.call_args_list if c.args[0] == "phase_update"
    ]
    assert len(phase_update_calls) == 1
    assert phase_update_calls[0].args[1].action == "phase_completed"
    assert phase_update_calls[0].args[1].key == "setup"


@pytest.mark.asyncio
async def test_manual_phase_ready(manager, bus, backend_client):
    """Phase with autoAdvance=False emits phase_ready, does NOT call complete_phase."""
    backend_client.get_phases.return_value = [
        {"key": "dev", "autoAdvance": False},
    ]

    transition = PhaseTransition(type="complete", key="dev", summary="Dev done")

    await manager.handle_transition(bus, "ctr-1", transition, "tok")

    backend_client.complete_phase.assert_not_called()
    phase_update_calls = [
        c for c in bus.emit.call_args_list if c.args[0] == "phase_update"
    ]
    assert len(phase_update_calls) == 1
    assert phase_update_calls[0].args[1].action == "phase_ready"
    assert phase_update_calls[0].args[1].key == "dev"
    assert phase_update_calls[0].args[1].summary == "Dev done"


@pytest.mark.asyncio
async def test_phase_start(manager, bus, backend_client):
    """Start transition emits phase_started event, no API call."""
    transition = PhaseTransition(type="start", key="dev")

    await manager.handle_transition(bus, "ctr-1", transition, "tok")

    backend_client.complete_phase.assert_not_called()
    backend_client.get_phases.assert_not_called()
    bus.emit.assert_awaited_once()
    call_args = bus.emit.call_args
    assert call_args.args[0] == "phase_update"
    assert call_args.args[1].action == "phase_started"
    assert call_args.args[1].key == "dev"


@pytest.mark.asyncio
async def test_phase_not_found(manager, bus, backend_client):
    """Phase not found in get_phases defaults to non-auto-advance (phase_ready)."""
    backend_client.get_phases.return_value = []

    transition = PhaseTransition(type="complete", key="unknown", summary="?")

    await manager.handle_transition(bus, "ctr-1", transition, "tok")

    backend_client.complete_phase.assert_not_called()
    phase_update_calls = [
        c for c in bus.emit.call_args_list if c.args[0] == "phase_update"
    ]
    assert len(phase_update_calls) == 1
    assert phase_update_calls[0].args[1].action == "phase_ready"
