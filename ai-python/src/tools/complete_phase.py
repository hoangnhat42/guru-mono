"""CompletePhaseTool — mark a build phase as complete."""
from dataclasses import dataclass
from typing import Optional

from .base import BackendGoClient


@dataclass
class CompletePhaseAction:
    phase_key: str
    summary: str


@dataclass
class CompletePhaseResult:
    success: bool
    next_phase: Optional[str]


class CompletePhaseTool:
    name = "complete_phase"
    description = (
        "Mark the current build phase as complete and move to the next one. "
        "phase_key must be one of: 'ba', 'design_frontend', 'backend', 'testing'. "
        "Provide a brief summary of what was accomplished in this phase."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self,
        container_id: str,
        auth_token: Optional[str],
        action: CompletePhaseAction,
    ) -> CompletePhaseResult:
        http = await self.client.get_client()
        try:
            resp = await http.patch(
                f"/containers/{container_id}/phases/{action.phase_key}",
                headers=self.client._headers(auth_token),
                json={"summary": action.summary},
            )
            resp.raise_for_status()
            data = resp.json()
            next_phase = data.get("nextPhase") or data.get("data", {}).get(
                "nextPhase"
            )
            return CompletePhaseResult(success=True, next_phase=next_phase)
        except Exception as e:
            return CompletePhaseResult(success=False, next_phase=None)
        finally:
            await http.aclose()

    @staticmethod
    def to_openai_tool() -> dict:
        return {
            "type": "function",
            "function": {
                "name": CompletePhaseTool.name,
                "description": CompletePhaseTool.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "phase_key": {
                            "type": "string",
                            "enum": ["ba", "design_frontend", "backend", "testing"],
                            "description": "The phase to mark as complete.",
                        },
                        "summary": {
                            "type": "string",
                            "description": "Brief summary of what was accomplished.",
                        },
                    },
                    "required": ["phase_key", "summary"],
                },
            },
        }
