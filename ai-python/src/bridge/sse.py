"""Bridge between agent execution and SSE stream to frontend.

Emits events in the EXACT format the frontend expects:
- {"type": "status", "data": {"status": str, "message": str}}
- {"type": "assistant", "data": {"content": str}}
- {"type": "exec_output", "data": {"command": str, "scope": str, "output": str, "exitCode": int, "success": bool}}
- {"type": "phase_update", "data": {"action": str, "key": str|null, "summary": str|null}}
- {"type": "file_written", "data": {"path": str, "size": int}}
- {"type": "refresh_preview", "data": {"reason": str}}
- {"type": "done", "data": {"id": str, "hasCommands": bool, "commands": int}}
- {"type": "error", "data": {"error": str}}
"""
import json
import uuid


class SSEBridge:
    def __init__(self):
        self.command_count = 0

    def _event(self, event_type: str, data: dict) -> str:
        payload = json.dumps({"type": event_type, "data": data})
        return f"data: {payload}\n\n"

    def status(self, status: str, message: str) -> str:
        return self._event("status", {"status": status, "message": message})

    def assistant(self, content: str) -> str:
        return self._event("assistant", {"content": content})

    def exec_output(self, command: str, scope: str, output: str, exit_code: int, success: bool) -> str:
        self.command_count += 1
        return self._event("exec_output", {
            "command": command, "scope": scope, "output": output,
            "exitCode": exit_code, "success": success,
        })

    def phase_update(self, action: str, key: str | None = None, summary: str | None = None) -> str:
        return self._event("phase_update", {"action": action, "key": key, "summary": summary})

    def file_written(self, path: str, size: int) -> str:
        """Emitted after each file is written so the frontend can show a diff panel."""
        return self._event("file_written", {"path": path, "size": size})

    def spec_saved(self, spec: dict, version: int) -> str:
        """Emitted after spec is persisted so the frontend can update the spec panel."""
        return self._event("spec_saved", {"spec": spec, "version": version})

    def refresh_preview(self, reason: str = "files_changed") -> str:
        return self._event("refresh_preview", {"reason": reason})

    def error(self, error_msg: str) -> str:
        return self._event("error", {"error": error_msg})

    def done(self, session_id: str | None = None) -> str:
        return self._event("done", {
            "id": session_id or str(uuid.uuid4()),
            "hasCommands": self.command_count > 0,
            "commands": self.command_count,
        })

    def done_marker(self) -> str:
        return "data: [DONE]\n\n"
