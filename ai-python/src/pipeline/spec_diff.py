"""Spec diff — compares old vs new spec to identify what changed.

Used by the planner to only regenerate files affected by the change,
instead of regenerating the entire project.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from src.models.spec import AppSpec, EntitySpec, ScreenSpec


@dataclass
class SpecDiff:
    """Describes what changed between two versions of a spec."""
    added_entities: list[str] = field(default_factory=list)
    removed_entities: list[str] = field(default_factory=list)
    modified_entities: list[str] = field(default_factory=list)

    added_screens: list[str] = field(default_factory=list)
    removed_screens: list[str] = field(default_factory=list)
    modified_screens: list[str] = field(default_factory=list)

    added_endpoints: list[str] = field(default_factory=list)
    removed_endpoints: list[str] = field(default_factory=list)

    auth_changed: bool = False
    project_meta_changed: bool = False

    @property
    def is_empty(self) -> bool:
        return not any([
            self.added_entities, self.removed_entities, self.modified_entities,
            self.added_screens, self.removed_screens, self.modified_screens,
            self.added_endpoints, self.removed_endpoints,
            self.auth_changed, self.project_meta_changed,
        ])

    @property
    def affected_entities(self) -> set[str]:
        """All entities that were added, removed, or modified."""
        return set(self.added_entities + self.removed_entities + self.modified_entities)

    @property
    def affected_screens(self) -> set[str]:
        """All screens that were added, removed, or modified."""
        return set(self.added_screens + self.removed_screens + self.modified_screens)

    def summary(self) -> str:
        """Human-readable summary of changes."""
        parts = []
        if self.added_entities:
            parts.append(f"Added entities: {', '.join(self.added_entities)}")
        if self.removed_entities:
            parts.append(f"Removed entities: {', '.join(self.removed_entities)}")
        if self.modified_entities:
            parts.append(f"Modified entities: {', '.join(self.modified_entities)}")
        if self.added_screens:
            parts.append(f"Added screens: {', '.join(self.added_screens)}")
        if self.removed_screens:
            parts.append(f"Removed screens: {', '.join(self.removed_screens)}")
        if self.modified_screens:
            parts.append(f"Modified screens: {', '.join(self.modified_screens)}")
        if self.auth_changed:
            parts.append("Auth configuration changed")
        return "; ".join(parts) if parts else "No changes detected"


def diff_specs(old: Optional[AppSpec], new: AppSpec) -> SpecDiff:
    """Compare two specs and return a diff describing what changed.

    If old is None, everything in new is treated as added.
    """
    if old is None:
        return SpecDiff(
            added_entities=[e.name for e in new.entities],
            added_screens=[s.name for s in new.screens],
            added_endpoints=[f"{ep.method.value} {ep.path}" for ep in new.api.endpoints],
        )

    diff = SpecDiff()

    # --- Entities ---
    old_entities = {e.name: e for e in old.entities}
    new_entities = {e.name: e for e in new.entities}

    for name in new_entities:
        if name not in old_entities:
            diff.added_entities.append(name)
        elif _entity_changed(old_entities[name], new_entities[name]):
            diff.modified_entities.append(name)

    for name in old_entities:
        if name not in new_entities:
            diff.removed_entities.append(name)

    # --- Screens ---
    old_screens = {s.name: s for s in old.screens}
    new_screens = {s.name: s for s in new.screens}

    for name in new_screens:
        if name not in old_screens:
            diff.added_screens.append(name)
        elif _screen_changed(old_screens[name], new_screens[name]):
            diff.modified_screens.append(name)

    for name in old_screens:
        if name not in new_screens:
            diff.removed_screens.append(name)

    # --- Endpoints ---
    old_eps = {f"{ep.method.value} {ep.path}" for ep in old.api.endpoints}
    new_eps = {f"{ep.method.value} {ep.path}" for ep in new.api.endpoints}
    diff.added_endpoints = list(new_eps - old_eps)
    diff.removed_endpoints = list(old_eps - new_eps)

    # --- Auth ---
    diff.auth_changed = old.auth.model_dump() != new.auth.model_dump()

    # --- Project meta ---
    diff.project_meta_changed = old.project.model_dump() != new.project.model_dump()

    # --- Propagate entity changes to dependent screens ---
    # If an entity changed, any screen referencing that entity is also affected
    for screen in new.screens:
        if screen.entity in diff.affected_entities and screen.name not in diff.affected_screens:
            diff.modified_screens.append(screen.name)

    return diff


def _entity_changed(old: EntitySpec, new: EntitySpec) -> bool:
    """Check if an entity's fields changed."""
    if old.table != new.table or old.description != new.description:
        return True
    old_fields = {f.name: f.model_dump() for f in old.fields}
    new_fields = {f.name: f.model_dump() for f in new.fields}
    return old_fields != new_fields


def _screen_changed(old: ScreenSpec, new: ScreenSpec) -> bool:
    """Check if a screen's definition changed."""
    return old.model_dump() != new.model_dump()
