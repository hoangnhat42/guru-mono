"""Tests for IR parser — extracting and validating IR from LLM responses."""

import pytest

from src.ir.parser import parse_ir_json
from src.ir.schema import AppIR
from src.tools.parser import parse_guru_tags


# --- guru-ir tag extraction ---

def test_guru_ir_tag_extracted():
    """<guru-ir> tag content extracted into ir_json field."""
    response = 'Analysis complete.\n<guru-ir>{"app_name": "CRM"}</guru-ir>\nDone.'
    result = parse_guru_tags(response)
    assert result.has_ir is True
    assert '"app_name"' in result.ir_json


def test_guru_ir_tag_stripped_from_content():
    """<guru-ir> tag removed from cleaned content."""
    response = 'Before\n<guru-ir>{"app_name": "CRM"}</guru-ir>\nAfter'
    result = parse_guru_tags(response)
    assert "<guru-ir>" not in result.cleaned_content
    assert "Before" in result.cleaned_content
    assert "After" in result.cleaned_content


def test_no_guru_ir_tag():
    """No <guru-ir> tag → has_ir is False."""
    response = "Just a normal response."
    result = parse_guru_tags(response)
    assert result.has_ir is False
    assert result.ir_json == ""


# --- IR JSON parsing ---

def test_parse_valid_ir():
    """Valid IR JSON parses into AppIR."""
    raw = '{"app_name": "CRM", "entities": [{"name": "Contact", "fields": [{"name": "id", "type": "uuid", "primary": true}]}]}'
    ir, warnings = parse_ir_json(raw)
    assert ir is not None
    assert ir.app_name == "CRM"
    assert len(ir.entities) == 1


def test_parse_ir_with_markdown_fences():
    """IR JSON wrapped in markdown code fences."""
    raw = '```json\n{"app_name": "CRM"}\n```'
    ir, warnings = parse_ir_json(raw)
    assert ir is not None
    assert ir.app_name == "CRM"


def test_parse_ir_with_trailing_commas():
    """IR JSON with trailing commas (common LLM artifact)."""
    raw = '{"app_name": "CRM", "entities": [], }'
    ir, warnings = parse_ir_json(raw)
    assert ir is not None
    assert ir.app_name == "CRM"


def test_parse_ir_with_comments():
    """IR JSON with single-line comments."""
    raw = '{\n  "app_name": "CRM", // the app name\n  "entities": []\n}'
    ir, warnings = parse_ir_json(raw)
    assert ir is not None


def test_parse_invalid_json():
    """Invalid JSON returns None + error."""
    raw = '{not valid json}'
    ir, errors = parse_ir_json(raw)
    assert ir is None
    assert len(errors) > 0
    assert "Invalid JSON" in errors[0]


def test_parse_invalid_schema():
    """Valid JSON but invalid schema returns None + errors."""
    raw = '{"app_name": "CRM", "entities": [{"name": "X", "fields": [{"name": "id", "type": "INVALID"}]}]}'
    ir, errors = parse_ir_json(raw)
    assert ir is None
    assert len(errors) > 0


def test_parse_empty_string():
    """Empty string returns None + error."""
    ir, errors = parse_ir_json("")
    assert ir is None
    assert len(errors) > 0


def test_parse_ir_with_reference_warnings():
    """IR with invalid entity references produces warnings."""
    raw = '{"app_name": "Test", "entities": [{"name": "A", "fields": [{"name": "id", "type": "uuid"}]}], "screens": [{"name": "BList", "entity": "B", "type": "list"}]}'
    ir, warnings = parse_ir_json(raw)
    assert ir is not None
    assert len(warnings) > 0
    assert "B" in warnings[0]
