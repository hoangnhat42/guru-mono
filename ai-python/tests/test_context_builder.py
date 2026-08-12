"""Tests for ContextBuilder: parallel fetching, caching, assembly order, and smart context."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.prompts.constants import (
    MAX_CONTEXT_CHARS,
    MAX_FILE_TREE_CHARS,
    MAX_SINGLE_FILE_CHARS,
)
from src.prompts.context_builder import ContextBuilder


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_mock_backend() -> MagicMock:
    """Create a mock BackendGoClient with sensible defaults."""
    backend = MagicMock()
    backend.get_file_tree = AsyncMock(return_value=[
        {
            "name": "src",
            "path": "src",
            "type": "directory",
            "children": [
                {"name": "App.tsx", "path": "src/App.tsx", "type": "file", "children": []},
                {"name": "main.tsx", "path": "src/main.tsx", "type": "file", "children": []},
            ],
        },
        {"name": "package.json", "path": "package.json", "type": "file", "children": []},
    ])
    backend.get_file_content = AsyncMock(return_value="// file content")
    backend.get_backend_status = AsyncMock(return_value={"status": "running"})
    backend.get_phases = AsyncMock(return_value=[])
    backend.get_documents = AsyncMock(return_value=[])
    return backend


def _make_mock_loader() -> MagicMock:
    """Create a mock InstructionLoader with sensible defaults."""
    loader = MagicMock()
    loader.load_core_instructions.return_value = "CORE INSTRUCTIONS\n"
    loader.analyze_user_request.return_value = (["refactoring_examples.md"], ["common_errors.md"])
    loader.load_examples.return_value = "\n--- RELEVANT EXAMPLES ---\nexample content\n"
    loader.load_context.return_value = "\n--- RELEVANT CONTEXT ---\ncontext content\n"
    return loader


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_build_system_prompt_assembly_order():
    """Verify prompt contains sections in Go order:
    core -> examples -> context -> file tree -> file contents -> backend status -> phases -> KB.
    """
    backend = _make_mock_backend()
    backend.get_documents.return_value = [{"content": "KB document text"}]
    backend.get_phases.return_value = [
        {"phase_key": "ba", "phase_label": "BA", "phase_order": 1, "status": "in_progress", "auto_advance": True},
    ]
    loader = _make_mock_loader()

    builder = ContextBuilder(backend, loader)
    prompt = await builder.build_system_prompt("c1", "refactor this code")

    # Check ordering via string index comparisons
    assert "CORE INSTRUCTIONS" in prompt
    idx_examples = prompt.index("RELEVANT EXAMPLES")
    idx_context = prompt.index("RELEVANT CONTEXT")
    idx_file_tree = prompt.index("PROJECT FILE TREE")
    idx_file_contents = prompt.index("PROJECT FILE CONTENTS")
    idx_backend = prompt.index("BACKEND STATUS")
    idx_phases = prompt.index("CURRENT PHASE")
    idx_kb = prompt.index("KNOWLEDGE BASE")

    assert idx_examples < idx_context < idx_file_tree < idx_file_contents < idx_backend < idx_phases < idx_kb


@pytest.mark.asyncio
async def test_project_context_cached():
    """Call build_system_prompt twice with same container_id.
    Backend methods should only be called once (second call hits cache).
    """
    backend = _make_mock_backend()
    loader = _make_mock_loader()
    builder = ContextBuilder(backend, loader)

    await builder.build_system_prompt("c1", "hello")
    await builder.build_system_prompt("c1", "hello again")

    # Backend fetches should happen only once
    assert backend.get_file_tree.await_count == 1
    assert backend.get_backend_status.await_count == 1
    assert backend.get_phases.await_count == 1
    assert backend.get_documents.await_count == 1


@pytest.mark.asyncio
async def test_cache_invalidation():
    """Call build_system_prompt, invalidate, call again. Backend called twice total."""
    backend = _make_mock_backend()
    loader = _make_mock_loader()
    builder = ContextBuilder(backend, loader)

    await builder.build_system_prompt("c1", "hello")
    builder.invalidate("c1")
    await builder.build_system_prompt("c1", "hello again")

    assert backend.get_file_tree.await_count == 2
    assert backend.get_backend_status.await_count == 2


@pytest.mark.asyncio
async def test_keyword_matching_not_cached():
    """Different user messages should produce different keyword sections even with same container."""
    backend = _make_mock_backend()
    loader = MagicMock()
    loader.load_core_instructions.return_value = "CORE\n"

    # First call: returns refactoring examples
    # Second call: returns different examples
    loader.analyze_user_request.side_effect = [
        (["refactoring_examples.md"], []),
        (["database_examples.md"], []),
    ]
    loader.load_examples.side_effect = [
        "\n--- RELEVANT EXAMPLES ---\nrefactoring stuff\n",
        "\n--- RELEVANT EXAMPLES ---\ndatabase stuff\n",
    ]
    loader.load_context.return_value = ""

    builder = ContextBuilder(backend, loader)
    prompt1 = await builder.build_system_prompt("c1", "refactor this code")
    prompt2 = await builder.build_system_prompt("c1", "create a database schema")

    assert "refactoring stuff" in prompt1
    assert "database stuff" in prompt2
    assert "database stuff" not in prompt1
    assert "refactoring stuff" not in prompt2

    # Both calls used analyze_user_request (per-request, not cached)
    assert loader.analyze_user_request.call_count == 2


@pytest.mark.asyncio
async def test_parallel_fetch():
    """Verify all 4 fetches start before any completes (parallel via asyncio.gather)."""
    started = {"file_tree": False, "status": False, "phases": False, "docs": False}
    all_started = asyncio.Event()

    async def mock_file_tree(*a, **kw):
        started["file_tree"] = True
        if all(started.values()):
            all_started.set()
        await asyncio.sleep(0)  # yield control
        try:
            await asyncio.wait_for(all_started.wait(), timeout=1.0)
        except asyncio.TimeoutError:
            pass
        return []

    async def mock_status(*a, **kw):
        started["status"] = True
        if all(started.values()):
            all_started.set()
        await asyncio.sleep(0)
        try:
            await asyncio.wait_for(all_started.wait(), timeout=1.0)
        except asyncio.TimeoutError:
            pass
        return {}

    async def mock_phases(*a, **kw):
        started["phases"] = True
        if all(started.values()):
            all_started.set()
        await asyncio.sleep(0)
        try:
            await asyncio.wait_for(all_started.wait(), timeout=1.0)
        except asyncio.TimeoutError:
            pass
        return []

    async def mock_docs(*a, **kw):
        started["docs"] = True
        if all(started.values()):
            all_started.set()
        await asyncio.sleep(0)
        try:
            await asyncio.wait_for(all_started.wait(), timeout=1.0)
        except asyncio.TimeoutError:
            pass
        return []

    backend = MagicMock()
    backend.get_file_tree = mock_file_tree
    backend.get_backend_status = mock_status
    backend.get_phases = mock_phases
    backend.get_documents = mock_docs
    backend.get_file_content = AsyncMock(return_value="")

    loader = _make_mock_loader()
    builder = ContextBuilder(backend, loader)

    await builder.build_system_prompt("c1", "hello")

    # If all started before any completed, all_started should be set
    assert all_started.is_set(), "Not all fetches started before any completed -- not parallel"


@pytest.mark.asyncio
async def test_smart_context_priority_ordering():
    """Priority files (src/App.tsx, package.json) appear before non-priority files."""
    backend = _make_mock_backend()
    backend.get_file_tree.return_value = [
        {"name": "README.md", "path": "README.md", "type": "file", "children": []},
        {"name": "package.json", "path": "package.json", "type": "file", "children": []},
        {
            "name": "src",
            "path": "src",
            "type": "directory",
            "children": [
                {"name": "App.tsx", "path": "src/App.tsx", "type": "file", "children": []},
                {"name": "utils.ts", "path": "src/utils.ts", "type": "file", "children": []},
            ],
        },
    ]

    file_contents = {
        "README.md": "# Readme",
        "package.json": '{"name": "test"}',
        "src/App.tsx": "export default App",
        "src/utils.ts": "export const util = 1",
    }

    async def get_content(cid, path, token=""):
        return file_contents.get(path, "")

    backend.get_file_content = get_content

    loader = _make_mock_loader()
    builder = ContextBuilder(backend, loader)
    prompt = await builder.build_system_prompt("c1", "hello")

    # Extract just the FILE CONTENTS section to avoid matching file tree names
    contents_start = prompt.index("PROJECT FILE CONTENTS")
    # Find next section or end
    next_section_idx = prompt.find("BACKEND STATUS", contents_start)
    contents_section = prompt[contents_start:next_section_idx] if next_section_idx > 0 else prompt[contents_start:]

    # src/App.tsx and package.json are priority files -- should appear before README.md and utils.ts
    idx_app = contents_section.index("src/App.tsx")
    idx_pkg = contents_section.index("package.json")
    idx_readme = contents_section.index("README.md")
    idx_utils = contents_section.index("src/utils.ts")

    # Priority files come first
    assert idx_app < idx_readme
    assert idx_app < idx_utils
    assert idx_pkg < idx_readme
    assert idx_pkg < idx_utils


@pytest.mark.asyncio
async def test_smart_context_forbidden_filtered():
    """Files matching forbidden patterns (node_modules) should NOT appear in smart context."""
    backend = _make_mock_backend()
    backend.get_file_tree.return_value = [
        {"name": "index.js", "path": "index.js", "type": "file", "children": []},
        {
            "name": "node_modules",
            "path": "node_modules",
            "type": "directory",
            "children": [
                {"name": "package.json", "path": "node_modules/package.json", "type": "file", "children": []},
            ],
        },
    ]

    loader = _make_mock_loader()
    builder = ContextBuilder(backend, loader)
    prompt = await builder.build_system_prompt("c1", "hello")

    assert "node_modules/package.json" not in prompt
    assert "index.js" in prompt


@pytest.mark.asyncio
async def test_file_tree_truncation():
    """Huge file tree should be capped at MAX_FILE_TREE_CHARS with truncation marker."""
    # Generate a very large file tree
    many_files = [
        {"name": f"file_{i:04d}.ts", "path": f"file_{i:04d}.ts", "type": "file", "children": []}
        for i in range(500)
    ]

    backend = _make_mock_backend()
    backend.get_file_tree.return_value = many_files
    backend.get_file_content = AsyncMock(return_value="x")

    loader = _make_mock_loader()
    builder = ContextBuilder(backend, loader)
    prompt = await builder.build_system_prompt("c1", "hello")

    # Find the file tree section
    tree_start = prompt.index("PROJECT FILE TREE")
    tree_section = prompt[tree_start:]
    # The next section boundary
    next_section = tree_section.find("PROJECT FILE CONTENTS")
    if next_section > 0:
        tree_section = tree_section[:next_section]

    assert "... (truncated)" in tree_section


@pytest.mark.asyncio
async def test_single_file_truncation():
    """Files larger than MAX_SINGLE_FILE_CHARS should be truncated."""
    backend = _make_mock_backend()
    backend.get_file_tree.return_value = [
        {"name": "big.ts", "path": "big.ts", "type": "file", "children": []},
    ]
    large_content = "x" * (MAX_SINGLE_FILE_CHARS + 1000)
    backend.get_file_content = AsyncMock(return_value=large_content)

    loader = _make_mock_loader()
    builder = ContextBuilder(backend, loader)
    prompt = await builder.build_system_prompt("c1", "hello")

    assert "... (truncated)" in prompt
    # The full large content should NOT be present
    assert large_content not in prompt


@pytest.mark.asyncio
async def test_gather_exception_handling():
    """If one backend method raises, build_system_prompt still succeeds with partial data."""
    backend = _make_mock_backend()
    # Make get_phases raise an exception
    backend.get_phases = AsyncMock(side_effect=RuntimeError("connection refused"))

    loader = _make_mock_loader()
    builder = ContextBuilder(backend, loader)

    # Should not raise
    prompt = await builder.build_system_prompt("c1", "hello")

    # Should still have core and other sections
    assert "CORE INSTRUCTIONS" in prompt
    assert "PROJECT FILE TREE" in prompt
    # Phases section should use the no-phases default since the fetch failed
    assert "CURRENT PHASE" in prompt
