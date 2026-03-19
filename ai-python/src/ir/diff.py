"""IR diff — compare two IR versions to determine what changed.

Used for selective regeneration: only regenerate files affected by the change.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from src.ir.schema import AppIR, Entity, EntityField, Screen, Workflow


@dataclass
class EntityChange:
    """Describes how an entity changed."""
    name: str
    change_type: str  # "added", "removed", "modified"
    added_fields: list[str] = field(default_factory=list)
    removed_fields: list[str] = field(default_factory=list)
    modified_fields: list[str] = field(default_factory=list)


@dataclass
class IRDiff:
    """Structured diff between two IR versions."""
    added_entities: list[str] = field(default_factory=list)
    removed_entities: list[str] = field(default_factory=list)
    modified_entities: list[EntityChange] = field(default_factory=list)
    added_screens: list[str] = field(default_factory=list)
    removed_screens: list[str] = field(default_factory=list)
    added_workflows: list[str] = field(default_factory=list)
    removed_workflows: list[str] = field(default_factory=list)
    roles_changed: bool = False
    permissions_changed: bool = False

    @property
    def has_changes(self) -> bool:
        return bool(
            self.added_entities or self.removed_entities or self.modified_entities
            or self.added_screens or self.removed_screens
            or self.added_workflows or self.removed_workflows
            or self.roles_changed or self.permissions_changed
        )

    @property
    def changed_entity_names(self) -> set[str]:
        """All entity names that were added, removed, or modified."""
        names: set[str] = set()
        names.update(self.added_entities)
        names.update(self.removed_entities)
        names.update(e.name for e in self.modified_entities)
        return names


def diff_ir(old: AppIR, new: AppIR) -> IRDiff:
    """Compare two IR versions and return structured changes."""
    result = IRDiff()

    # --- Entities ---
    old_entities = {e.name: e for e in old.entities}
    new_entities = {e.name: e for e in new.entities}

    old_names = set(old_entities.keys())
    new_names = set(new_entities.keys())

    result.added_entities = sorted(new_names - old_names)
    result.removed_entities = sorted(old_names - new_names)

    # Check modified entities (field-level diff)
    for name in old_names & new_names:
        change = _diff_entity(old_entities[name], new_entities[name])
        if change:
            result.modified_entities.append(change)

    # --- Screens ---
    old_screens = {s.name for s in old.screens}
    new_screens = {s.name for s in new.screens}
    result.added_screens = sorted(new_screens - old_screens)
    result.removed_screens = sorted(old_screens - new_screens)

    # --- Workflows ---
    old_workflows = {w.name for w in old.workflows}
    new_workflows = {w.name for w in new.workflows}
    result.added_workflows = sorted(new_workflows - old_workflows)
    result.removed_workflows = sorted(old_workflows - new_workflows)

    # --- Roles & Permissions ---
    result.roles_changed = set(old.roles) != set(new.roles)
    result.permissions_changed = old.permissions != new.permissions

    return result


def _diff_entity(old: Entity, new: Entity) -> EntityChange | None:
    """Compare two versions of the same entity. Returns None if unchanged."""
    old_fields = {f.name: f for f in old.fields}
    new_fields = {f.name: f for f in new.fields}

    old_names = set(old_fields.keys())
    new_names = set(new_fields.keys())

    added = sorted(new_names - old_names)
    removed = sorted(old_names - new_names)

    # Check for modified fields (same name, different attributes)
    modified: list[str] = []
    for name in old_names & new_names:
        if _field_changed(old_fields[name], new_fields[name]):
            modified.append(name)
    modified.sort()

    if not added and not removed and not modified:
        # Also check if description changed
        if old.description == new.description:
            return None

    return EntityChange(
        name=old.name,
        change_type="modified",
        added_fields=added,
        removed_fields=removed,
        modified_fields=modified,
    )


def _field_changed(old: EntityField, new: EntityField) -> bool:
    """Check if a field's attributes changed."""
    return (
        old.type != new.type
        or old.required != new.required
        or old.unique != new.unique
        or old.default != new.default
        or old.ref != new.ref
        or old.enum_values != new.enum_values
    )
