"""Tests for guru-tag parser -- all 6 tag types, normalization, cleaning, load_examples."""

from src.tools.models import GuruCommand, ProcessedResponse
from src.tools.parser import normalize_file_path, parse_guru_tags, parse_load_examples


# --- guru-write ---


def test_parse_guru_write():
    response = '<guru-write file_path="src/App.tsx">import React from "react";\n\nexport default function App() {\n  return <div>Hello</div>;\n}</guru-write>'
    result = parse_guru_tags(response)
    assert result.has_commands is True
    assert len(result.commands) == 1
    cmd = result.commands[0]
    assert cmd.type == "write"
    assert cmd.file_path == "src/App.tsx"
    assert 'import React from "react"' in cmd.content
    assert "export default function App" in cmd.content


def test_parse_guru_write_multiple():
    response = (
        '<guru-write file_path="src/App.tsx">app content</guru-write>\n'
        '<guru-write file_path="src/index.tsx">index content</guru-write>'
    )
    result = parse_guru_tags(response)
    assert result.has_commands is True
    assert len(result.commands) == 2
    assert result.commands[0].type == "write"
    assert result.commands[0].file_path == "src/App.tsx"
    assert result.commands[0].content == "app content"
    assert result.commands[1].type == "write"
    assert result.commands[1].file_path == "src/index.tsx"
    assert result.commands[1].content == "index content"


# --- guru-rename ---


def test_parse_guru_rename():
    response = '<guru-rename from="src/old.tsx" to="src/new.tsx" />'
    result = parse_guru_tags(response)
    assert result.has_commands is True
    assert len(result.commands) == 1
    cmd = result.commands[0]
    assert cmd.type == "rename"
    assert cmd.old_path == "src/old.tsx"
    assert cmd.new_path == "src/new.tsx"


# --- guru-delete ---


def test_parse_guru_delete():
    response = '<guru-delete file_path="src/unused.tsx" />'
    result = parse_guru_tags(response)
    assert result.has_commands is True
    assert len(result.commands) == 1
    cmd = result.commands[0]
    assert cmd.type == "delete"
    assert cmd.file_path == "src/unused.tsx"


# --- guru-add-dependency ---


def test_parse_guru_add_dependency():
    response = '<guru-add-dependency package="axios" scope="frontend" />'
    result = parse_guru_tags(response)
    assert result.has_commands is True
    assert len(result.commands) == 1
    cmd = result.commands[0]
    assert cmd.type == "add-dependency"
    assert cmd.package == "axios"
    assert cmd.scope == "frontend"


def test_parse_guru_add_dependency_default_scope():
    response = '<guru-add-dependency package="lodash" />'
    result = parse_guru_tags(response)
    assert len(result.commands) == 1
    cmd = result.commands[0]
    assert cmd.type == "add-dependency"
    assert cmd.package == "lodash"
    assert cmd.scope == "frontend"


# --- guru-db-push ---


def test_parse_guru_db_push():
    response = "<guru-db-push />"
    result = parse_guru_tags(response)
    assert result.has_commands is True
    assert len(result.commands) == 1
    cmd = result.commands[0]
    assert cmd.type == "db-push"


# --- guru-exec ---


def test_parse_guru_exec():
    response = '<guru-exec command="go mod tidy" scope="backend" />'
    result = parse_guru_tags(response)
    assert result.has_commands is True
    assert len(result.commands) == 1
    cmd = result.commands[0]
    assert cmd.type == "exec"
    assert cmd.command == "go mod tidy"
    assert cmd.scope == "backend"


def test_parse_guru_exec_default_scope():
    response = '<guru-exec command="ls -la" />'
    result = parse_guru_tags(response)
    assert len(result.commands) == 1
    cmd = result.commands[0]
    assert cmd.type == "exec"
    assert cmd.command == "ls -la"
    assert cmd.scope == "backend"


# --- normalize_file_path ---


def test_normalize_file_path_src_prefix():
    assert normalize_file_path("components/App.tsx") == "src/components/App.tsx"


def test_normalize_file_path_already_src():
    assert normalize_file_path("src/App.tsx") == "src/App.tsx"


def test_normalize_file_path_backend():
    assert normalize_file_path("backend/main.go") == "backend/main.go"


def test_normalize_file_path_top_level():
    assert normalize_file_path("package.json") == "package.json"


def test_normalize_file_path_public():
    assert normalize_file_path("public/index.html") == "public/index.html"


# --- cleaning ---


def test_clean_thinking_tags():
    response = "before <guru-thinking>secret thoughts here</guru-thinking> after"
    result = parse_guru_tags(response)
    assert "secret thoughts" not in result.cleaned_content
    assert "before" in result.cleaned_content
    assert "after" in result.cleaned_content


def test_preserve_guru_code():
    response = "text <guru-code>const x = 1;</guru-code> more text"
    result = parse_guru_tags(response)
    assert "const x = 1;" in result.cleaned_content
    # The guru-code tags themselves should be removed
    assert "<guru-code>" not in result.cleaned_content
    assert "</guru-code>" not in result.cleaned_content


# --- load_examples ---


def test_parse_load_examples():
    response = "<load_examples>file1.md, file2.md</load_examples>"
    result = parse_load_examples(response)
    assert result == ["file1.md", "file2.md"]


# --- mixed / edge cases ---


def test_parse_mixed_response():
    response = (
        "Here is the code:\n"
        "<guru-thinking>planning the implementation...</guru-thinking>\n"
        '<guru-write file_path="src/App.tsx">app code here</guru-write>\n'
        '<guru-add-dependency package="react-router" />\n'
        '<guru-exec command="npm run build" scope="frontend" />\n'
        "That should do it!"
    )
    result = parse_guru_tags(response)
    assert result.has_commands is True
    assert len(result.commands) == 3
    types = [c.type for c in result.commands]
    assert "write" in types
    assert "add-dependency" in types
    assert "exec" in types
    # Thinking should be stripped
    assert "planning the implementation" not in result.cleaned_content
    # Surrounding text preserved
    assert "Here is the code" in result.cleaned_content
    assert "That should do it" in result.cleaned_content


def test_no_tags():
    response = "Just a plain text response with no tags."
    result = parse_guru_tags(response)
    assert result.has_commands is False
    assert len(result.commands) == 0
    assert result.cleaned_content == response
