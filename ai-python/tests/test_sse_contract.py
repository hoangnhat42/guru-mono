"""SSE event contract tests -- validates ai-python events match Go backend JSON exactly."""

import json

import pytest

from src.events.types import (
    AssistantEventData,
    DoneEventData,
    ErrorEventData,
    EventType,
    ExecOutputEventData,
    PhaseUpdateEventData,
    StatusEventData,
    StreamEvent,
    UserEventData,
)


class TestStatusEvent:
    def test_status_event_format(self):
        data = StatusEventData(status="analyzing", message="Analyzing your request...")
        event = {"type": "status", "data": data.model_dump(by_alias=True)}
        assert event == {
            "type": "status",
            "data": {"status": "analyzing", "message": "Analyzing your request..."},
        }

    def test_all_valid_status_values(self):
        valid = [
            "analyzing",
            "planning",
            "generating_frontend",
            "generating_backend",
            "generating_db",
            "building",
            "fixing_errors",
            "ready",
        ]
        for s in valid:
            data = StatusEventData(status=s, message=f"Test {s}")
            assert data.model_dump(by_alias=True)["status"] == s


class TestUserEvent:
    def test_user_event_with_attachments(self):
        data = UserEventData(
            id="550e8400-e29b-41d4-a716-446655440000",
            content="Hello",
            attachments=[
                {
                    "type": "image",
                    "data": "base64",
                    "name": "file.png",
                    "mimeType": "image/png",
                    "size": 12345,
                }
            ],
        )
        out = data.model_dump(by_alias=True)
        assert out["id"] == "550e8400-e29b-41d4-a716-446655440000"
        assert out["content"] == "Hello"
        assert out["attachments"][0]["mimeType"] == "image/png"

    def test_user_event_empty_attachments_is_list_not_null(self):
        data = UserEventData(id="abc", content="hi")
        out = data.model_dump(by_alias=True)
        assert out["attachments"] == []  # MUST be [], never None


class TestAssistantEvent:
    def test_assistant_event_content_only(self):
        data = AssistantEventData(content="Hello")
        out = data.model_dump(by_alias=True)
        assert out == {"content": "Hello"}
        assert "id" not in out  # Go does NOT send id in assistant chunks


class TestExecOutputEvent:
    def test_exec_output_camel_case(self):
        data = ExecOutputEventData(
            command="npm run build",
            scope="frontend",
            output="Build successful",
            exit_code=0,
            success=True,
        )
        out = data.model_dump(by_alias=True)
        assert out == {
            "command": "npm run build",
            "scope": "frontend",
            "output": "Build successful",
            "exitCode": 0,
            "success": True,
        }
        assert "exit_code" not in out  # Must NOT have snake_case


class TestPhaseUpdateEvent:
    def test_plan_created_minimal(self):
        data = PhaseUpdateEventData(action="plan_created")
        out = data.model_dump(by_alias=True, exclude_none=True)
        assert out == {"action": "plan_created"}
        assert "key" not in out
        assert "summary" not in out

    def test_phase_completed_with_key(self):
        data = PhaseUpdateEventData(action="phase_completed", key="phase-1")
        out = data.model_dump(by_alias=True, exclude_none=True)
        assert out == {"action": "phase_completed", "key": "phase-1"}

    def test_phase_ready_with_summary(self):
        data = PhaseUpdateEventData(
            action="phase_ready", key="phase-2", summary="Frontend complete"
        )
        out = data.model_dump(by_alias=True, exclude_none=True)
        assert out == {
            "action": "phase_ready",
            "key": "phase-2",
            "summary": "Frontend complete",
        }


class TestErrorEvent:
    def test_error_event_format(self):
        data = ErrorEventData(error="Something went wrong")
        out = data.model_dump(by_alias=True)
        assert out == {"error": "Something went wrong"}


class TestDoneEvent:
    def test_done_event_camel_case(self):
        data = DoneEventData(id="msg-123", has_commands=True, commands=5)
        out = data.model_dump(by_alias=True)
        assert out == {"id": "msg-123", "hasCommands": True, "commands": 5}
        assert "has_commands" not in out  # Must NOT have snake_case

    def test_done_event_defaults(self):
        data = DoneEventData(id="msg-456")
        out = data.model_dump(by_alias=True)
        assert out["hasCommands"] is False
        assert out["commands"] == 0


class TestFullEventSequence:
    """Test the complete event sequence matches Go flow."""

    def test_typical_flow_json_serialization(self):
        """Verify each event in a typical flow serializes to valid JSON matching Go format."""
        events = [
            {
                "type": "status",
                "data": StatusEventData(
                    status="analyzing", message="Analyzing your request..."
                ).model_dump(by_alias=True),
            },
            {
                "type": "user",
                "data": UserEventData(
                    id="u1", content="Hello", attachments=[]
                ).model_dump(by_alias=True),
            },
            {
                "type": "status",
                "data": StatusEventData(
                    status="planning", message="AI is planning..."
                ).model_dump(by_alias=True),
            },
            {
                "type": "assistant",
                "data": AssistantEventData(content="Hi").model_dump(by_alias=True),
            },
            {
                "type": "status",
                "data": StatusEventData(
                    status="ready", message="Application is ready!"
                ).model_dump(by_alias=True),
            },
            {
                "type": "done",
                "data": DoneEventData(
                    id="a1", has_commands=False, commands=0
                ).model_dump(by_alias=True),
            },
        ]
        for event in events:
            serialized = json.dumps(event)
            parsed = json.loads(serialized)
            assert parsed["type"] in [
                "status",
                "user",
                "assistant",
                "done",
            ]
            assert "data" in parsed
