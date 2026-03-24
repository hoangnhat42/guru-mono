"""Step 1: Spec Engine — generates or updates the application IR.

Converts natural language requirements into a structured AppSpec JSON.
For new projects: generates from scratch.
For edits: loads existing spec, applies changes, validates.
"""
from __future__ import annotations

import json
import logging
from typing import Optional

from litellm import acompletion

from src.models.spec import AppSpec, parse_spec, empty_spec
from src.pipeline.base import load_prompt, load_shared, extract_json

logger = logging.getLogger(__name__)

MAX_SPEC_RETRIES = 2


async def generate_spec(
    message: str,
    model_id: str,
    api_key: str,
) -> tuple[AppSpec | None, list[str]]:
    """Generate a new spec from user requirements.

    Returns (spec, errors). Errors is empty on success.
    """
    system_parts = [
        load_prompt("spec_generate"),
        load_shared("tech_stack"),
    ]
    system_prompt = "\n\n".join(p for p in system_parts if p)

    for attempt in range(MAX_SPEC_RETRIES + 1):
        user_content = f"User requirement:\n{message}"
        if attempt > 0:
            user_content += f"\n\nPrevious attempt had errors: {errors}. Fix them."

        try:
            response = await acompletion(
                model=model_id,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_content},
                ],
                api_key=api_key,
                max_tokens=8000,
                temperature=0.1,
                stream=False,
            )

            raw_text = response.choices[0].message.content
            data = extract_json(raw_text)
            if not data:
                errors = ["LLM output is not valid JSON"]
                continue

            spec, errors = parse_spec(data)
            if not errors:
                logger.info(f"[spec] Generated spec v{spec.version}: {len(spec.entities)} entities, {len(spec.screens)} screens")
                return spec, []

            logger.warning(f"[spec] Validation errors (attempt {attempt+1}): {errors}")

        except Exception as e:
            logger.error(f"[spec] LLM call failed: {e}")
            errors = [str(e)]

    return None, errors


async def update_spec(
    message: str,
    current_spec: AppSpec,
    classification_desc: str,
    model_id: str,
    api_key: str,
) -> tuple[AppSpec | None, list[str]]:
    """Update an existing spec based on the user's change request.

    Returns (updated_spec, errors). Errors is empty on success.
    """
    system_parts = [
        load_prompt("spec_update"),
        load_shared("tech_stack"),
    ]
    system_prompt = "\n\n".join(p for p in system_parts if p)

    current_json = current_spec.model_dump_json(indent=2, by_alias=True)

    for attempt in range(MAX_SPEC_RETRIES + 1):
        user_content = (
            f"Current spec:\n{current_json}\n\n"
            f"Requested change: {classification_desc}\n\n"
            f"User message: {message}"
        )
        if attempt > 0:
            user_content += f"\n\nPrevious attempt had errors: {errors}. Fix them."

        try:
            response = await acompletion(
                model=model_id,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_content},
                ],
                api_key=api_key,
                max_tokens=8000,
                temperature=0.1,
                stream=False,
            )

            raw_text = response.choices[0].message.content
            data = extract_json(raw_text)
            if not data:
                errors = ["LLM output is not valid JSON"]
                continue

            spec, errors = parse_spec(data)
            if not errors:
                logger.info(f"[spec] Updated spec to v{spec.version}: {len(spec.entities)} entities")
                return spec, []

            logger.warning(f"[spec] Validation errors (attempt {attempt+1}): {errors}")

        except Exception as e:
            logger.error(f"[spec] LLM call failed: {e}")
            errors = [str(e)]

    return None, errors


async def present_spec_to_user(spec: AppSpec) -> str:
    """Format the spec as a human-readable summary for the user to confirm.

    This is NOT an LLM call — just formatting.
    """
    lines = []
    lines.append(f"**{spec.project.name}** — {spec.project.description}")
    lines.append("")

    if spec.entities:
        lines.append("### Entities")
        for entity in spec.entities:
            desc = f" — {entity.description}" if entity.description else ""
            lines.append(f"- **{entity.name}** (`{entity.table}`){desc}")
            for f in entity.fields:
                if f.primary:
                    continue
                if f.name in ("created_at", "updated_at"):
                    continue
                extras = []
                if f.required:
                    extras.append("required")
                if f.reference:
                    extras.append(f"→ {f.reference}")
                if f.enum_values:
                    extras.append(f"[{', '.join(f.enum_values)}]")
                extra_str = f" ({', '.join(extras)})" if extras else ""
                lines.append(f"  - `{f.name}`: {f.type.value}{extra_str}")
        lines.append("")

    if spec.screens:
        lines.append("### Pages")
        for screen in spec.screens:
            entity_str = f" [{screen.entity}]" if screen.entity else ""
            features_str = f" — {', '.join(screen.features)}" if screen.features else ""
            lines.append(f"- **{screen.name}** (`{screen.route}`) {screen.type.value}{entity_str}{features_str}")
        lines.append("")

    if spec.api.endpoints:
        lines.append(f"### API Endpoints ({len(spec.api.endpoints)} total)")
        for ep in spec.api.endpoints:
            lines.append(f"- `{ep.method.value} {spec.api.prefix}{ep.path}` → {ep.handler}")
        lines.append("")

    lines.append("Does this match what you had in mind? Any changes before I start building?")
    return "\n".join(lines)
