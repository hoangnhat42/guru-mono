"""Parse and validate IR JSON from LLM responses."""

from __future__ import annotations

import json
import re

import structlog
from pydantic import ValidationError

from src.ir.schema import AppIR

logger = structlog.get_logger()


def parse_ir_json(raw_json: str) -> tuple[AppIR | None, list[str]]:
    """Parse raw JSON string into validated AppIR.

    Returns (AppIR, []) on success, or (None, [error_messages]) on failure.
    Handles common LLM JSON issues (markdown fences, trailing commas, comments).
    """
    if not raw_json or not raw_json.strip():
        return None, ["Empty IR JSON"]

    cleaned = _clean_llm_json(raw_json)

    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError as e:
        return None, [f"Invalid JSON: {e}"]

    try:
        ir = AppIR(**data)
    except ValidationError as e:
        errors = [f"{err['loc']}: {err['msg']}" for err in e.errors()]
        return None, errors

    warnings = ir.validation_warnings
    if warnings:
        for w in warnings:
            logger.warning("ir_validation_warning", warning=w)

    return ir, warnings


def _clean_llm_json(raw: str) -> str:
    """Clean common LLM JSON artifacts."""
    text = raw.strip()

    # Remove markdown code fences
    if text.startswith("```"):
        # Remove opening fence (```json or ```)
        text = re.sub(r'^```\w*\n?', '', text)
        # Remove closing fence
        text = re.sub(r'\n?```$', '', text)
        text = text.strip()

    # Remove single-line comments (// ...)
    text = re.sub(r'//[^\n]*', '', text)

    # Remove trailing commas before } or ]
    text = re.sub(r',\s*([}\]])', r'\1', text)

    return text
