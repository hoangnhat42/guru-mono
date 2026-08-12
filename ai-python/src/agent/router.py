import os
from dataclasses import dataclass


@dataclass
class ModelTier:
    name: str
    model_id: str


class ModelRouter:
    """Selects LLM model based on task complexity and retry count."""

    def __init__(self):
        self.fast = ModelTier(
            name="fast",
            model_id=os.getenv("MODEL_FAST") or "google/gemini-2.0-flash-001",
        )
        self.default = ModelTier(
            name="default",
            model_id=os.getenv("MODEL_DEFAULT") or "google/gemini-2.5-flash",
        )
        self.premium = ModelTier(
            name="premium",
            model_id=os.getenv("MODEL_PREMIUM") or "anthropic/claude-sonnet-4",
        )

    _EDIT_KEYWORDS = [
        "sửa", "đổi", "fix", "change", "update", "thêm", "xóa",
        "color", "màu", "rename", "move", "remove", "delete",
        "chỉnh", "thay", "bỏ", "ẩn", "hiện",
    ]

    def select(
        self,
        message: str,
        file_count: int = 0,
        retry_count: int = 0,
        ui_mode: bool = False,
    ) -> ModelTier:
        # UI mode uses default (Gemini) — good quality, cost-effective
        # Only escalate to premium on retries
        if ui_mode:
            if retry_count >= 2:
                return self.premium
            return self.default
        if retry_count >= 2:
            return self.premium
        has_files = file_count > 3
        is_short = len(message) < 150
        msg_lower = message.lower()
        is_edit = any(kw in msg_lower for kw in self._EDIT_KEYWORDS)
        if has_files and is_short and is_edit:
            return self.fast
        return self.default
