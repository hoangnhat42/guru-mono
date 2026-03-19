"""IR (Intermediate Representation) — structured contract between prompt and code.

The IR fully describes an application before any code is written.
BA Agent produces it, Schema/Contract Agent consumes it.
"""
from __future__ import annotations

from enum import Enum
from typing import Any

from pydantic import BaseModel, Field, model_validator


class FieldType(str, Enum):
    UUID = "uuid"
    STRING = "string"
    TEXT = "text"
    INTEGER = "integer"
    DECIMAL = "decimal"
    BOOLEAN = "boolean"
    DATETIME = "datetime"
    DATE = "date"
    JSON = "json"
    ENUM = "enum"


class EntityField(BaseModel):
    name: str
    type: FieldType
    required: bool = False
    primary: bool = False
    unique: bool = False
    default: Any = None
    ref: str | None = None  # "EntityName.field_name" for foreign keys
    enum_values: list[str] | None = None  # for enum type


class Entity(BaseModel):
    name: str  # PascalCase, e.g. "PurchaseOrder"
    fields: list[EntityField]
    description: str = ""


class ScreenType(str, Enum):
    LIST = "list"
    FORM = "form"
    DETAIL = "detail"
    DASHBOARD = "dashboard"
    SETTINGS = "settings"


class Screen(BaseModel):
    name: str  # PascalCase component name
    entity: str | None = None  # linked entity name (None for dashboard/settings)
    type: ScreenType
    features: list[str] = Field(default_factory=list)
    mode: str | None = None  # "create_edit", "create_only", "edit_only" for forms


class WorkflowStep(BaseModel):
    action: str
    on_fail: str = "reject"
    use_transaction: bool = False
    description: str = ""


class Workflow(BaseModel):
    name: str
    entity: str  # which entity this workflow operates on
    trigger: str = "manual"  # "manual", "on_create", "on_update", "scheduled"
    steps: list[WorkflowStep]
    description: str = ""


class AppIR(BaseModel):
    """The complete Intermediate Representation of an application."""
    app_name: str
    description: str = ""
    entities: list[Entity] = Field(default_factory=list)
    screens: list[Screen] = Field(default_factory=list)
    workflows: list[Workflow] = Field(default_factory=list)
    roles: list[str] = Field(default_factory=lambda: ["admin"])
    permissions: dict[str, list[str]] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_references(self) -> "AppIR":
        """Check that screen.entity and workflow.entity reference existing entities."""
        entity_names = {e.name for e in self.entities}
        warnings: list[str] = []

        for screen in self.screens:
            if screen.entity and screen.entity not in entity_names:
                warnings.append(f"Screen '{screen.name}' references unknown entity '{screen.entity}'")

        for workflow in self.workflows:
            if workflow.entity not in entity_names:
                warnings.append(f"Workflow '{workflow.name}' references unknown entity '{workflow.entity}'")

        if warnings:
            self.__dict__["_validation_warnings"] = warnings

        return self

    @property
    def validation_warnings(self) -> list[str]:
        return self.__dict__.get("_validation_warnings", [])
