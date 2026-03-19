"""Tests for _extract_file_paths helper."""

from src.llm.pipeline import _extract_file_paths


def test_extract_from_list_of_dicts():
    tree = [
        {"type": "file", "path": "src/App.tsx"},
        {"type": "directory", "path": "src/pages", "children": [
            {"type": "file", "path": "src/pages/Home.tsx"},
        ]},
    ]
    result = _extract_file_paths(tree)
    assert "src/App.tsx" in result
    assert "src/pages/Home.tsx" in result


def test_extract_from_string_tree():
    tree = """├── src/
│   ├── App.tsx
│   └── pages/
│       └── Home.tsx
├── package.json"""
    result = _extract_file_paths(tree)
    assert "App.tsx" in result
    assert "Home.tsx" in result
    assert "package.json" in result


def test_extract_empty():
    assert _extract_file_paths("") == set()
    assert _extract_file_paths([]) == set()
    assert _extract_file_paths({}) == set()
