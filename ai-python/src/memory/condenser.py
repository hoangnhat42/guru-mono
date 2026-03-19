"""Condenser: LLM-based conversation summarization with token budget awareness."""

from __future__ import annotations

import tiktoken
import structlog

from src.memory.types import ChatMessage

logger = structlog.get_logger()

# Model context windows (OpenRouter reports these)
MODEL_CONTEXT_WINDOWS: dict[str, int] = {
    "minimax/minimax-m2.7": 1_000_000,
    "anthropic/claude-sonnet-4": 200_000,
    "openai/gpt-4o": 128_000,
    "openai/gpt-4o-mini": 128_000,
    "google/gemini-2.0-flash": 1_000_000,
}
DEFAULT_CONTEXT_WINDOW = 128_000

CONDENSATION_SYSTEM_PROMPT = """You are a conversation summarizer for an AI coding assistant.
Given a conversation history between a user and an AI assistant building a web application,
create a concise summary that preserves:

1. USER INTENT: What the user is building and key requirements
2. DECISIONS MADE: Technology choices, architecture decisions
3. FILES MODIFIED: List of files created/edited with brief description
4. CURRENT STATE: What works, what's in progress, any errors
5. IMPORTANT CONTEXT: API endpoints, data models, environment details

Be concise. Use bullet points. Skip pleasantries and routine status messages.
Aim for 200-400 words."""


class Condenser:
    """Summarizes old conversation messages via LLM when approaching token budget."""

    def __init__(self, llm_client: object, condensation_model: str, active_model: str):
        self._llm_client = llm_client
        self._condensation_model = condensation_model
        self._active_model = active_model
        try:
            self._encoding = tiktoken.encoding_for_model("gpt-4o")
        except KeyError:
            self._encoding = tiktoken.get_encoding("cl100k_base")

    def count_tokens(self, text: str) -> int:
        """Count tokens in a text string using tiktoken."""
        return len(self._encoding.encode(text))

    def count_messages_tokens(self, messages: list[ChatMessage]) -> int:
        """Sum token counts across a list of ChatMessages."""
        return sum(self.count_tokens(m.content) for m in messages)

    def get_context_window(self) -> int:
        """Return context window size for the active model."""
        return MODEL_CONTEXT_WINDOWS.get(self._active_model, DEFAULT_CONTEXT_WINDOW)

    async def prepare_messages(
        self, messages: list[ChatMessage], system_prompt_tokens: int = 0
    ) -> list[dict[str, str]]:
        """Convert ChatMessages to LLM API format, condensing if over budget.

        Returns list of dicts with 'role' and 'content' keys (no system prompt -- caller adds that).
        """
        if not messages:
            return []

        context_window = self.get_context_window()
        # Reserve 30% for response + system prompt
        budget = int(context_window * 0.7) - system_prompt_tokens

        total_tokens = self.count_messages_tokens(messages)

        if total_tokens <= budget:
            return [{"role": m.role, "content": m.content} for m in messages]

        # Split: summarize older half, keep recent half
        midpoint = len(messages) // 2
        older = messages[:midpoint]
        recent = messages[midpoint:]

        logger.info(
            "condensing_messages",
            older_count=len(older),
            recent_count=len(recent),
            total_tokens=total_tokens,
            budget=budget,
        )

        summary = await self._summarize(older)

        result: list[dict[str, str]] = [
            {"role": "system", "content": f"Previous conversation summary:\n{summary}"},
        ]
        result.extend({"role": m.role, "content": m.content} for m in recent)
        return result

    async def _summarize(self, messages: list[ChatMessage]) -> str:
        """Call LLM to summarize a list of messages. Uses condensation model."""
        conversation_text = "\n".join(f"{m.role}: {m.content}" for m in messages)
        summarize_messages = [
            {"role": "system", "content": CONDENSATION_SYSTEM_PROMPT},
            {"role": "user", "content": f"Summarize this conversation:\n\n{conversation_text}"},
        ]

        # Collect streamed tokens into summary
        parts: list[str] = []
        async for token in self._llm_client.stream_chat(summarize_messages):  # type: ignore[union-attr]
            parts.append(token)
            # Safety: cap summary at ~500 tokens worth of text
            if len(parts) > 2000:
                break

        summary = "".join(parts)
        logger.info("condensation_complete", summary_length=len(summary))
        return summary
