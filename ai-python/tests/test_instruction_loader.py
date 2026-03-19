"""Tests for InstructionLoader."""

import pytest

from src.prompts.instruction_loader import (
    CONTEXT_TRIGGERS,
    EXAMPLE_TRIGGERS,
    InstructionLoader,
)


@pytest.fixture
def instructions_dir(tmp_path):
    """Create a temporary instructions directory with sample files."""
    # Core instructions
    (tmp_path / "guru_core.txt").write_text(
        "You are GURU, an AI coding assistant.", encoding="utf-8"
    )

    # Examples subdirectory
    examples = tmp_path / "examples"
    examples.mkdir()
    (examples / "component_creation_examples.md").write_text(
        "# Component Creation\nCreate React components like this...",
        encoding="utf-8",
    )
    (examples / "refactoring_examples.md").write_text(
        "# Refactoring\nRefactor code by...", encoding="utf-8"
    )

    # Context subdirectory
    context = tmp_path / "context"
    context.mkdir()
    (context / "common_errors.md").write_text(
        "# Common Errors\nHere are common errors and fixes...",
        encoding="utf-8",
    )
    (context / "project_structure.md").write_text(
        "# Project Structure\nOrganize your project as...",
        encoding="utf-8",
    )

    return tmp_path


@pytest.fixture
def loader(instructions_dir):
    return InstructionLoader(str(instructions_dir))


# ------------------------------------------------------------------
# Trigger map counts (must match Go)
# ------------------------------------------------------------------


def test_example_triggers_count():
    assert len(EXAMPLE_TRIGGERS) == 12


def test_context_triggers_count():
    assert len(CONTEXT_TRIGGERS) == 12


# ------------------------------------------------------------------
# Core instructions
# ------------------------------------------------------------------


def test_load_core_instructions(loader):
    core = loader.load_core_instructions()
    assert "GURU" in core
    assert "AI coding assistant" in core


# ------------------------------------------------------------------
# analyze_user_request
# ------------------------------------------------------------------


def test_analyze_finds_component_example(loader):
    examples, context = loader.analyze_user_request(
        "I need a new React component"
    )
    assert "component_creation_examples.md" in examples


def test_analyze_finds_common_errors_context(loader):
    examples, context = loader.analyze_user_request("fix this bug")
    assert "common_errors.md" in context


def test_analyze_no_match(loader):
    examples, context = loader.analyze_user_request("hello world")
    assert examples == []
    assert context == []


def test_analyze_case_insensitive(loader):
    examples, _ = loader.analyze_user_request("REFACTOR the entire module")
    assert "refactoring_examples.md" in examples


def test_analyze_multiple_matches(loader):
    examples, context = loader.analyze_user_request(
        "refactor the component and fix the error in the project structure"
    )
    assert "refactoring_examples.md" in examples
    assert "component_creation_examples.md" in examples
    assert "common_errors.md" in context
    assert "project_structure.md" in context


# ------------------------------------------------------------------
# load_examples / load_context
# ------------------------------------------------------------------


def test_load_examples_with_content(loader):
    result = loader.load_examples(["component_creation_examples.md"])
    assert "--- RELEVANT EXAMPLES ---" in result
    assert "## component_creation_examples.md" in result
    assert "Create React components" in result


def test_load_examples_empty_list(loader):
    assert loader.load_examples([]) == ""


def test_load_context_with_content(loader):
    result = loader.load_context(["common_errors.md"])
    assert "--- RELEVANT CONTEXT ---" in result
    assert "## common_errors.md" in result
    assert "Common Errors" in result


def test_load_context_empty_list(loader):
    assert loader.load_context([]) == ""


def test_load_examples_unknown_file(loader):
    result = loader.load_examples(["nonexistent.md"])
    assert "--- RELEVANT EXAMPLES ---" in result
    # Should not crash, just skip the unknown file


def test_load_context_unknown_file(loader):
    result = loader.load_context(["nonexistent.md"])
    assert "--- RELEVANT CONTEXT ---" in result
