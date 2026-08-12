from unittest.mock import MagicMock

from src.api.middleware import get_forwarded_context


def test_forwarded_context_extraction():
    request = MagicMock()
    request.headers = {"X-Container-ID": "c123", "X-User-ID": "u456"}

    context = get_forwarded_context(request)

    assert context.container_id == "c123"
    assert context.user_id == "u456"


def test_forwarded_context_missing_headers():
    request = MagicMock()
    request.headers = {}

    context = get_forwarded_context(request)

    assert context.container_id is None
    assert context.user_id is None
