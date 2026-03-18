class OpenRouterError(Exception):
    """Base exception for OpenRouter API errors."""

    def __init__(self, message: str, status_code: int | None = None):
        self.status_code = status_code
        super().__init__(message)


class RateLimitError(OpenRouterError):
    """Raised on 429 responses -- retryable."""

    def __init__(self, message: str = "Rate limited by OpenRouter"):
        super().__init__(message, status_code=429)
