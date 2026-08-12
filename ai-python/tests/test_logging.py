import io
import json
import logging

from src.logging import setup_logging


def test_structured_json_output():
    setup_logging(json_logs=True, log_level="info")

    # Redirect the root logger's handler stream to capture output
    root = logging.getLogger()
    stream = io.StringIO()
    original_stream = root.handlers[0].stream
    root.handlers[0].stream = stream

    try:
        logger = logging.getLogger("test_json")
        logger.info("test message")

        output = stream.getvalue().strip()
        assert output, "No log output captured"

        parsed = json.loads(output)
        assert "event" in parsed
        assert "level" in parsed or "log_level" in parsed
    finally:
        root.handlers[0].stream = original_stream


def test_console_renderer_in_dev_mode():
    setup_logging(json_logs=False, log_level="debug")

    root = logging.getLogger()
    stream = io.StringIO()
    original_stream = root.handlers[0].stream
    root.handlers[0].stream = stream

    try:
        logger = logging.getLogger("test_console")
        logger.debug("dev mode message")

        output = stream.getvalue().strip()
        assert output, "No log output captured"

        # Console renderer output should NOT be valid JSON
        with __import__("pytest").raises(json.JSONDecodeError):
            json.loads(output)
    finally:
        root.handlers[0].stream = original_stream
