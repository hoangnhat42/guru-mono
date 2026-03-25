"""Base classes and utilities shared across pipeline steps."""
from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Optional

logger = logging.getLogger(__name__)

INSTRUCTIONS_DIR = Path("/app/instructions")


def load_prompt(step_name: str) -> str:
    """Load a step prompt from instructions/steps/{step_name}.md"""
    path = INSTRUCTIONS_DIR / "steps" / f"{step_name}.md"
    if path.exists():
        return path.read_text(encoding="utf-8")
    logger.warning(f"[pipeline] Prompt not found: {path}")
    return ""


def load_shared(name: str) -> str:
    """Load a shared context file from instructions/shared/{name}.md"""
    path = INSTRUCTIONS_DIR / "shared" / f"{name}.md"
    if path.exists():
        return path.read_text(encoding="utf-8")
    logger.warning(f"[pipeline] Shared context not found: {path}")
    return ""


def load_keyword_context(message: str) -> str:
    """Load additional context files whose keywords appear in the message."""
    KEYWORD_MAP: dict[str, list[str]] = {
        "backend": ["context/backend_api_documentation.md", "context/golang_api_documentation.md"],
        "go ": ["context/golang_api_documentation.md"],
        "golang": ["context/golang_api_documentation.md"],
        "database": ["context/backend_api_documentation.md"],
        "postgres": ["context/backend_api_documentation.md"],
        "component": ["context/component_catalog.md"],
        "shadcn": ["context/shadcn_documentation.md"],
        "ui": ["context/component_catalog.md"],
        "error": ["context/common_errors.md"],
        "saas": ["context/fullstack_saas_documentation.md"],
        "fullstack": ["context/fullstack_saas_documentation.md"],
        "vite": ["context/vite_react_documentation.md"],
        "route": ["context/vite_react_documentation.md"],
        "crud": ["context/backend_api_documentation.md"],
        "api": ["context/backend_api_documentation.md"],
    }

    message_lower = message.lower()
    seen: set[str] = set()
    parts: list[str] = []

    for keyword, rel_paths in KEYWORD_MAP.items():
        if keyword in message_lower:
            for rel in rel_paths:
                if rel in seen:
                    continue
                seen.add(rel)
                path = INSTRUCTIONS_DIR / rel
                if path.exists():
                    parts.append(path.read_text(encoding="utf-8"))

    return "\n\n".join(parts)


def build_messages(system_prompt: str, user_content: str, model_id: str) -> list[dict]:
    """Build LLM messages list, with prompt caching for Claude/Anthropic models.

    For Claude models (via OpenRouter or direct), the system prompt is marked with
    cache_control so the provider caches it across requests — reducing cost ~60%
    and latency ~30% for the static instruction portions.
    """
    model_lower = model_id.lower()
    is_claude = "claude" in model_lower or "anthropic" in model_lower

    if is_claude:
        system_msg: dict = {
            "role": "system",
            "content": [
                {
                    "type": "text",
                    "text": system_prompt,
                    "cache_control": {"type": "ephemeral"},
                }
            ],
        }
    else:
        system_msg = {"role": "system", "content": system_prompt}

    return [system_msg, {"role": "user", "content": user_content}]


def extract_json(text: str) -> Optional[dict]:
    """Extract JSON from LLM response, handling markdown fences."""
    text = text.strip()

    # Remove markdown code fences
    if text.startswith("```"):
        lines = text.split("\n")
        # Remove first line (```json or ```)
        lines = lines[1:]
        # Remove last line (```)
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()

    try:
        return json.loads(text)
    except json.JSONDecodeError:
        # Try to find JSON object in the text
        start = text.find("{")
        end = text.rfind("}") + 1
        if start >= 0 and end > start:
            try:
                return json.loads(text[start:end])
            except json.JSONDecodeError:
                pass
    return None
