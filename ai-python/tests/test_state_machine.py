"""Tests for ProjectStateMachine."""

from unittest.mock import AsyncMock

import pytest

from src.pipeline.state_machine import (
    ProjectState,
    ProjectStateMachine,
    STATE_DEFINITIONS,
    VALID_TRANSITIONS,
)


@pytest.fixture
def backend_client():
    client = AsyncMock()
    client.write_file.return_value = {"success": True}
    client.get_file_content.return_value = ""
    return client


@pytest.fixture
def sm(backend_client):
    return ProjectStateMachine(backend_client)


@pytest.mark.asyncio
async def test_default_state_is_draft(sm):
    state = await sm.get_current_state("ctr-1")
    assert state == ProjectState.DRAFT_SPEC


@pytest.mark.asyncio
async def test_valid_transition(sm):
    result = await sm.transition("ctr-1", ProjectState.CONFIRMED_SPEC)
    assert result.success is True
    assert result.from_state == ProjectState.DRAFT_SPEC
    assert result.to_state == ProjectState.CONFIRMED_SPEC


@pytest.mark.asyncio
async def test_invalid_transition(sm):
    result = await sm.transition("ctr-1", ProjectState.DEPLOYED)
    assert result.success is False
    assert "Cannot transition" in result.error


@pytest.mark.asyncio
async def test_state_persisted(sm, backend_client):
    await sm.transition("ctr-1", ProjectState.CONFIRMED_SPEC)
    backend_client.write_file.assert_awaited()
    state = await sm.get_current_state("ctr-1")
    assert state == ProjectState.CONFIRMED_SPEC


@pytest.mark.asyncio
async def test_approval_gate_confirmed_spec(sm):
    await sm.transition("ctr-1", ProjectState.CONFIRMED_SPEC)
    # CONFIRMED_SPEC requires approval
    result = await sm.handle_approval("ctr-1", approved=True)
    assert result.success is True
    assert result.to_state == ProjectState.SCHEMA_READY


@pytest.mark.asyncio
async def test_approval_rejected_rollback(sm):
    await sm.transition("ctr-1", ProjectState.CONFIRMED_SPEC)
    result = await sm.handle_approval("ctr-1", approved=False)
    assert result.success is True
    assert result.to_state == ProjectState.DRAFT_SPEC


@pytest.mark.asyncio
async def test_approval_on_non_approval_state(sm):
    result = await sm.handle_approval("ctr-1", approved=True)
    assert result.success is False
    assert "does not require approval" in result.error


@pytest.mark.asyncio
async def test_load_state_from_container(backend_client):
    backend_client.get_file_content.return_value = '{"state": "fe_ready"}'
    sm = ProjectStateMachine(backend_client)
    state = await sm.get_current_state("ctr-1")
    assert state == ProjectState.FE_READY


@pytest.mark.asyncio
async def test_sequential_transitions(sm):
    await sm.transition("ctr-1", ProjectState.CONFIRMED_SPEC)
    await sm.transition("ctr-1", ProjectState.SCHEMA_READY)
    await sm.transition("ctr-1", ProjectState.FE_GENERATING)
    await sm.transition("ctr-1", ProjectState.FE_READY)
    state = await sm.get_current_state("ctr-1")
    assert state == ProjectState.FE_READY


@pytest.mark.asyncio
async def test_phase_to_state_mapping(sm):
    assert sm.map_phase_to_state("ba") == ProjectState.DRAFT_SPEC
    assert sm.map_phase_to_state("design_frontend") == ProjectState.FE_GENERATING
    assert sm.map_phase_to_state("backend") == ProjectState.BE_GENERATING
    assert sm.map_phase_to_state("unknown") is None


def test_all_states_have_definitions():
    for state in ProjectState:
        assert state in STATE_DEFINITIONS


def test_all_states_have_transitions():
    for state in ProjectState:
        assert state in VALID_TRANSITIONS
