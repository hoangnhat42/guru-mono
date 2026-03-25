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
from src.pipeline.base import load_prompt, load_shared, extract_json, build_messages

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
                messages=build_messages(system_prompt, user_content, model_id),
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
                messages=build_messages(system_prompt, user_content, model_id),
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
    """Format the spec as a friendly, non-technical summary.

    Shows what the app will look like from a USER perspective —
    no database tables, no API endpoints, no internal field types.
    """
    lines = []
    lines.append(f"I'll build **{spec.project.name}** for you!")
    lines.append("")

    # Describe data in user-friendly terms
    if spec.entities:
        for entity in spec.entities:
            fields = []
            for f in entity.fields:
                if f.primary or f.name in ("created_at", "updated_at", "id"):
                    continue
                if f.enum_values:
                    fields.append(f"{f.name} ({', '.join(f.enum_values)})")
                else:
                    fields.append(f.name)
            if fields:
                lines.append(f"Each **{entity.name.lower()}** will have: {', '.join(fields)}")
        lines.append("")

    # Describe pages in plain language
    if spec.screens:
        page_descriptions = []
        for screen in spec.screens:
            if screen.type.value == "dashboard":
                page_descriptions.append("A **dashboard** with stats and charts")
            elif screen.type.value == "list":
                features = []
                if "search" in screen.features:
                    features.append("search")
                if "filter" in screen.features:
                    features.append("filter")
                if "sort" in screen.features:
                    features.append("sort")
                feat_str = f" with {', '.join(features)}" if features else ""
                page_descriptions.append(f"A **{screen.entity or 'data'} list**{feat_str}")
            elif screen.type.value == "form":
                if "edit" in screen.name.lower():
                    page_descriptions.append(f"An **edit form** for {screen.entity or 'items'}")
                else:
                    page_descriptions.append(f"A **create form** for new {screen.entity or 'items'}")
            elif screen.type.value == "custom":
                # Use the screen name as description for custom pages
                name = screen.name.replace("_", " ").replace("-", " ")
                page_descriptions.append(f"A **{name}** page")
            elif screen.type.value == "detail":
                page_descriptions.append(f"A **{screen.entity or 'item'} detail** page")

        if page_descriptions:
            lines.append("**Pages I'll create:**")
            for desc in page_descriptions:
                lines.append(f"- {desc}")
            lines.append("")

    lines.append("Ready to build? Say **yes** or tell me what to change.")
    return "\n".join(lines)
