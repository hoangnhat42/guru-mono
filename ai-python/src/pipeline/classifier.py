"""Step 0: Classify user intent.

Fast, cheap LLM call to determine what the user wants before committing to
expensive generation. Uses the FAST model tier (Gemini Flash).
"""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from typing import Optional

from litellm import acompletion

from src.pipeline.base import load_prompt, extract_json, build_messages

logger = logging.getLogger(__name__)


@dataclass
class Classification:
    intent: str  # new_project, edit, question, fix_bug, confirm, generate_tests
    scope: dict = field(default_factory=dict)
    description: str = ""
    complexity: str = "moderate"  # simple, moderate, complex


async def classify(
    message: str,
    has_spec: bool,
    history_summary: str,
    model_id: str,
    api_key: str,
) -> Classification:
    """Classify the user's intent. Returns a Classification dataclass.

    Uses a focused prompt and structured output for fast, deterministic results.
    Falls back to heuristics if LLM call fails.
    """
    # Quick heuristic shortcuts (avoid LLM call for obvious cases)
    msg_lower = message.strip().lower()

    # Social / conversational messages (greetings, "who are you", help)
    social_patterns = [
        "bạn là ai", "bạn là gì", "hello", "hi", "hey", "xin chào",
        "chào", "help", "giúp", "who are you", "what are you",
        "what can you do", "bạn làm được gì",
    ]
    if any(p in msg_lower for p in social_patterns) and len(msg_lower) < 50:
        return Classification(intent="question", description="Social/conversational message")

    # Confirmations — split into exact-only and substring-safe sets
    # Exact: only match if the ENTIRE message is this phrase (ambiguous words like "build", "start")
    exact_confirm = {
        "yes", "ok", "okay", "sure", "go ahead", "looks good", "looks great",
        "được", "ổn", "đúng rồi", "làm đi", "bắt đầu", "tiếp tục",
        "build", "start", "proceed", "continue", "do it", "ship it",
        "build it", "create it", "make it", "match", "matched",
        "confirm", "approved", "lgtm", "đồng ý", "ok luôn", "oke",
        "go", "let's go", "yep", "yup", "y", "đi", "ừ", "ừm",
    }
    # Substring-safe: can appear inside a short message and still mean "confirm"
    substring_confirm = {
        "looks good", "looks great", "go ahead", "do it", "ship it",
        "lgtm", "đúng rồi", "ok luôn",
    }
    if msg_lower in exact_confirm:
        return Classification(intent="confirm", description="User confirms the plan")
    if len(msg_lower) < 40 and any(w in msg_lower for w in substring_confirm):
        return Classification(intent="confirm", description="User confirms the plan")

    # New project (first message, no spec, no history)
    if not has_spec and not history_summary:
        return Classification(
            intent="new_project",
            scope={"frontend": True, "backend": False, "database": False},
            description=f"New project: {message[:100]}",
            complexity="complex",
        )

    # LLM classification for ambiguous cases
    system_prompt = load_prompt("classify")
    if not system_prompt:
        # Fallback if prompt file not found
        return _heuristic_classify(message, has_spec)

    user_content = f"User message: {message}"
    if has_spec:
        user_content += "\n\nProject has an existing spec (not a new project)."
    if history_summary:
        user_content += f"\n\nConversation context: {history_summary}"

    try:
        response = await acompletion(
            model=model_id,
            messages=build_messages(system_prompt, user_content, model_id),
            api_key=api_key,
            max_tokens=500,
            temperature=0.0,
            stream=False,
        )

        raw = response.choices[0].message.content
        data = extract_json(raw)
        if data:
            return Classification(
                intent=data.get("intent", "edit"),
                scope=data.get("scope", {}),
                description=data.get("description", ""),
                complexity=data.get("complexity", "moderate"),
            )
    except Exception as e:
        logger.warning(f"[classify] LLM call failed, using heuristics: {e}")

    return _heuristic_classify(message, has_spec)


def _heuristic_classify(message: str, has_spec: bool) -> Classification:
    """Fallback classification using keyword matching."""
    msg_lower = message.lower()

    # Bug fix indicators — only clear error/crash signals, NOT "blank"/"empty" (those are edit requests)
    bug_words = ["lỗi", "error", "crash", "broken", "không hoạt động",
                 "doesn't work", "not working", "fails", "bug", "exception"]
    # Only classify as fix_bug if NO edit-like words are present
    edit_words = ["thêm", "tạo", "add", "create", "change", "update", "modify", "sửa", "đổi", "ui"]
    if any(w in msg_lower for w in bug_words) and not any(w in msg_lower for w in edit_words):
        return Classification(intent="fix_bug", description=message[:100], complexity="moderate")

    # Question indicators
    question_words = ["how", "what", "why", "explain", "?", "tại sao", "như thế nào"]
    if any(w in msg_lower for w in question_words):
        return Classification(intent="question", description=message[:100], complexity="simple")

    # Backend request — ONLY when user EXPLICITLY asks for backend
    backend_explicit = ["tạo backend", "generate backend", "add backend", "thêm backend",
                        "create backend", "build backend", "add database", "add persistence"]
    if any(w in msg_lower for w in backend_explicit):
        return Classification(
            intent="edit",
            scope={"backend": True, "frontend": True, "database": True},
            description=message[:100],
            complexity="complex",
        )

    # Default: edit — FRONTEND ONLY (never auto-include backend)
    return Classification(
        intent="edit",
        scope={"frontend": True, "backend": False},
        description=message[:100],
        complexity="moderate",
    )
