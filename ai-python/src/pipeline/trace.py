"""Pipeline trace context — structured observability for pipeline runs.

Each pipeline run gets a unique trace_id. Every step logs with this ID,
making it easy to correlate events in a single pipeline execution.

Usage:
    trace = PipelineTrace(container_id="abc", message="I want a todo app")
    trace.step_start("classify")
    trace.step_end("classify", result={"intent": "new_project"})
    trace.step_start("spec")
    ...
    summary = trace.summary()
"""
from __future__ import annotations

import logging
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Optional

logger = logging.getLogger(__name__)


@dataclass
class StepRecord:
    """Record of a single pipeline step execution."""
    name: str
    started_at: float
    ended_at: float = 0.0
    duration_ms: int = 0
    status: str = "running"  # running, completed, failed, skipped
    result_summary: str = ""
    error: str = ""


class PipelineTrace:
    """Trace context for a pipeline run.

    Provides structured logging + timing for each step.
    All log messages include the trace_id for easy correlation.
    """

    def __init__(self, container_id: str, message: str):
        self.trace_id = uuid.uuid4().hex[:12]
        self.container_id = container_id
        self.message_preview = message[:80]
        self.started_at = time.time()
        self.steps: list[StepRecord] = []
        self._current_step: Optional[StepRecord] = None

        logger.info(
            "[pipeline] trace_start",
            extra=self._ctx(event="trace_start", message_preview=self.message_preview),
        )

    def step_start(self, step_name: str) -> None:
        """Mark the start of a pipeline step."""
        record = StepRecord(name=step_name, started_at=time.time())
        self._current_step = record
        self.steps.append(record)

        logger.info(
            f"[pipeline] step_start: {step_name}",
            extra=self._ctx(event="step_start", step=step_name),
        )

    def step_end(
        self,
        step_name: str,
        status: str = "completed",
        result: Any = None,
        error: str = "",
    ) -> None:
        """Mark the end of a pipeline step."""
        record = self._find_step(step_name)
        if not record:
            return

        record.ended_at = time.time()
        record.duration_ms = int((record.ended_at - record.started_at) * 1000)
        record.status = status
        record.error = error

        if result:
            record.result_summary = self._summarize_result(step_name, result)

        log_fn = logger.info if status == "completed" else logger.warning
        log_fn(
            f"[pipeline] step_end: {step_name} ({record.duration_ms}ms) [{status}]",
            extra=self._ctx(
                event="step_end",
                step=step_name,
                duration_ms=record.duration_ms,
                status=status,
                result_summary=record.result_summary,
                error=error,
            ),
        )

    def step_skip(self, step_name: str, reason: str = "") -> None:
        """Mark a step as skipped."""
        record = StepRecord(
            name=step_name,
            started_at=time.time(),
            ended_at=time.time(),
            status="skipped",
            result_summary=reason,
        )
        self.steps.append(record)

        logger.info(
            f"[pipeline] step_skip: {step_name} ({reason})",
            extra=self._ctx(event="step_skip", step=step_name, reason=reason),
        )

    def finish(self, status: str = "completed") -> None:
        """Mark the entire pipeline as finished."""
        total_ms = int((time.time() - self.started_at) * 1000)
        step_summary = ", ".join(
            f"{s.name}={s.status}({s.duration_ms}ms)" for s in self.steps
        )

        logger.info(
            f"[pipeline] trace_end ({total_ms}ms) [{status}] steps=[{step_summary}]",
            extra=self._ctx(
                event="trace_end",
                total_ms=total_ms,
                status=status,
                steps_count=len(self.steps),
                step_summary=step_summary,
            ),
        )

    def summary(self) -> dict:
        """Return a structured summary of the pipeline run."""
        total_ms = int((time.time() - self.started_at) * 1000)
        return {
            "trace_id": self.trace_id,
            "container_id": self.container_id,
            "total_ms": total_ms,
            "steps": [
                {
                    "name": s.name,
                    "status": s.status,
                    "duration_ms": s.duration_ms,
                    "result": s.result_summary,
                    "error": s.error,
                }
                for s in self.steps
            ],
        }

    def _find_step(self, name: str) -> Optional[StepRecord]:
        for s in reversed(self.steps):
            if s.name == name:
                return s
        return None

    def _ctx(self, **kwargs) -> dict:
        """Build extra context for structured logging."""
        return {
            "trace_id": self.trace_id,
            "container_id": self.container_id,
            **kwargs,
        }

    @staticmethod
    def _summarize_result(step_name: str, result: Any) -> str:
        """Create a brief summary of a step's result."""
        if step_name == "classify" and hasattr(result, "intent"):
            return f"intent={result.intent}, complexity={result.complexity}"
        if step_name == "spec" and hasattr(result, "entities"):
            return f"{len(result.entities)} entities, {len(result.screens)} screens"
        if step_name == "plan" and hasattr(result, "operations"):
            return f"{len(result.operations)} file operations"
        if step_name == "generate":
            if isinstance(result, int):
                return f"{result} files generated"
        if step_name == "validate" and hasattr(result, "success"):
            return f"success={result.success}, errors={len(result.errors)}"
        return str(result)[:100] if result else ""
