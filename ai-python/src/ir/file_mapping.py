"""Map IR entities and screens to generated file paths.

Enables selective regeneration: when an entity changes,
only its associated files need to be regenerated.
"""

from __future__ import annotations

import re

from src.ir.schema import AppIR, Entity, Screen, ScreenType


def _to_snake_case(name: str) -> str:
    """Convert PascalCase to snake_case."""
    return re.sub(r'([A-Z])', r'_\1', name).lower().lstrip('_')


def _to_kebab_case(name: str) -> str:
    """Convert PascalCase to kebab-case for URL paths."""
    return _to_snake_case(name).replace("_", "-")


def build_file_mapping(ir: AppIR) -> dict[str, list[str]]:
    """Map each IR entity to the files it generates.

    Returns a dict where keys are entity names and values are lists of file paths.
    Also includes a "_shared" key for files not tied to a specific entity.
    """
    mapping: dict[str, list[str]] = {}

    for entity in ir.entities:
        name = entity.name
        snake = _to_snake_case(name)
        kebab = _to_kebab_case(name)

        files: list[str] = []

        # Backend files
        files.append(f"backend/migrations/{snake}.sql")

        # Frontend type definitions
        files.append(f"src/types/{snake}.ts")

        # Frontend API hooks
        files.append(f"src/hooks/use{name}.ts")

        mapping[name] = files

    # Map screens to their entity's file list
    for screen in ir.screens:
        screen_file = _screen_to_file(screen)
        if screen.entity and screen.entity in mapping:
            mapping[screen.entity].append(screen_file)
        else:
            # Screens without entity (dashboard, settings) go to _shared
            mapping.setdefault("_shared", []).append(screen_file)

    # Shared files (always regenerated)
    shared = mapping.setdefault("_shared", [])
    shared.extend([
        "src/App.tsx",  # routing
        "src/types/index.ts",  # type barrel file
    ])

    return mapping


def _screen_to_file(screen: Screen) -> str:
    """Convert a screen definition to a file path."""
    # Use the screen name directly as the component file name
    return f"src/pages/{screen.name}.tsx"


def affected_files_from_entities(
    changed_entities: set[str],
    file_mapping: dict[str, list[str]],
) -> set[str]:
    """Given changed entity names, return all files that need regeneration."""
    files: set[str] = set()

    for entity_name in changed_entities:
        if entity_name in file_mapping:
            files.update(file_mapping[entity_name])

    # Always include shared files when any entity changes
    if changed_entities and "_shared" in file_mapping:
        files.update(file_mapping["_shared"])

    return files
