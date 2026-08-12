"""GURU Spec IR (Intermediate Representation) — the structured contract between pipeline steps.

Every generated project has a spec that describes its entities, pages, API endpoints,
and relationships. All pipeline steps read/write this spec. The spec is stored as JSONB
in the project_specs table and versioned on every mutation.

Usage:
    spec = AppSpec.model_validate(json_data)
    errors = spec.validate_references()  # cross-entity checks
    json_str = spec.model_dump_json(indent=2)
"""
from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Optional

from pydantic import BaseModel, Field, field_validator, model_validator


# ---------------------------------------------------------------------------
# Enums
# ---------------------------------------------------------------------------

class FieldType(str, Enum):
    uuid = "uuid"
    string = "string"
    text = "text"
    integer = "integer"
    decimal = "decimal"
    boolean = "boolean"
    datetime = "datetime"
    date = "date"
    json = "json"
    enum = "enum"


class ScreenType(str, Enum):
    list = "list"
    form = "form"
    detail = "detail"
    dashboard = "dashboard"
    settings = "settings"
    custom = "custom"


class EndpointMethod(str, Enum):
    GET = "GET"
    POST = "POST"
    PUT = "PUT"
    PATCH = "PATCH"
    DELETE = "DELETE"


# ---------------------------------------------------------------------------
# Field spec
# ---------------------------------------------------------------------------

class FieldSpec(BaseModel):
    """A single field on an entity."""
    name: str = Field(..., min_length=1, pattern=r"^[a-z][a-z0-9_]*$")
    type: FieldType
    primary: bool = False
    required: bool = False
    unique: bool = False
    default: Optional[str] = None
    max_length: Optional[int] = None
    reference: Optional[str] = None  # "EntityName.field_name"
    enum_values: Optional[list[str]] = None
    description: Optional[str] = None

    @field_validator("default", mode="before")
    @classmethod
    def coerce_default_to_str(cls, v: object) -> str | None:
        if v is None:
            return None
        if isinstance(v, bool):
            return str(v).lower()  # False -> "false", True -> "true"
        return str(v)

    @model_validator(mode="after")
    def check_enum_values(self):
        if self.type == FieldType.enum and not self.enum_values:
            raise ValueError(f"Field '{self.name}' is enum but has no enum_values")
        if self.type != FieldType.enum and self.enum_values:
            raise ValueError(f"Field '{self.name}' has enum_values but type is {self.type}")
        return self


# ---------------------------------------------------------------------------
# Entity spec
# ---------------------------------------------------------------------------

class EntitySpec(BaseModel):
    """A database entity (table)."""
    name: str = Field(..., min_length=1, pattern=r"^[A-Z][a-zA-Z0-9]*$")
    table: str = Field(..., min_length=1, pattern=r"^[a-z][a-z0-9_]*$")
    description: Optional[str] = None
    fields: list[FieldSpec] = Field(..., min_length=1)

    @model_validator(mode="after")
    def must_have_primary_key(self):
        pks = [f for f in self.fields if f.primary]
        if not pks:
            raise ValueError(f"Entity '{self.name}' has no primary key field")
        return self

    def field_names(self) -> set[str]:
        return {f.name for f in self.fields}


# ---------------------------------------------------------------------------
# Screen / Page spec
# ---------------------------------------------------------------------------

class WidgetSpec(BaseModel):
    """A dashboard widget."""
    type: str  # stat_card, chart, activity_feed, etc.
    label: str = ""
    title: Optional[str] = None  # AI sometimes sends 'title' instead of 'label'
    entity: Optional[str] = None
    chart_type: Optional[str] = None  # pie, bar, line, area
    group_by: Optional[str] = None
    query: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def fill_label_from_title(cls, data: dict) -> dict:
        if isinstance(data, dict):
            if not data.get("label") and data.get("title"):
                data["label"] = data["title"]
            elif not data.get("label"):
                data["label"] = data.get("type", "Widget")
        return data


class ScreenSpec(BaseModel):
    """A frontend page/screen."""
    name: str = Field(..., min_length=1)
    route: str = Field(..., min_length=1)
    type: ScreenType
    entity: Optional[str] = None  # linked entity for list/form/detail
    features: list[str] = Field(default_factory=list)  # search, filter, sort, pagination, export
    actions: list[str] = Field(default_factory=list)  # create, edit, delete, change_status
    fields: list[str] = Field(default_factory=list)  # field names to show on form
    widgets: list[WidgetSpec] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# API endpoint spec
# ---------------------------------------------------------------------------

class EndpointSpec(BaseModel):
    """A backend API endpoint."""
    method: EndpointMethod
    path: str = Field(..., min_length=1)
    handler: str = Field(..., min_length=1)
    entity: Optional[str] = None
    features: list[str] = Field(default_factory=list)  # pagination, search, filter
    auth_required: bool = True
    description: Optional[str] = None


# ---------------------------------------------------------------------------
# Auth spec
# ---------------------------------------------------------------------------

class AuthSpec(BaseModel):
    """Authentication & authorization config."""
    enabled: bool = False
    roles: list[str] = Field(default_factory=list)
    permissions: dict[str, list[str]] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# Top-level App Spec
# ---------------------------------------------------------------------------

class AppSpec(BaseModel):
    """Complete application specification — the IR between all pipeline steps.

    This is the single source of truth for what the generated app should contain.
    Pipeline steps read and mutate this spec:
      - Classifier: creates initial skeleton
      - SpecEngine: fills in entities, screens, endpoints
      - Planner: reads spec to determine file operations
      - Generator: reads spec to produce code
      - Validator: checks generated code against spec
    """
    schema_version: str = Field(default="guru-spec-v1", alias="$schema")
    project: ProjectMeta
    entities: list[EntitySpec] = Field(default_factory=list)
    screens: list[ScreenSpec] = Field(default_factory=list)
    api: APISpec = Field(default_factory=lambda: APISpec())
    auth: AuthSpec = Field(default_factory=AuthSpec)
    version: int = 1
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    model_config = {"populate_by_name": True}

    # ------------------------------------------------------------------
    # Cross-entity validation
    # ------------------------------------------------------------------

    def validate_references(self) -> list[str]:
        """Validate all cross-entity references. Returns list of error messages."""
        errors: list[str] = []
        entity_map: dict[str, EntitySpec] = {e.name: e for e in self.entities}
        entity_names = set(entity_map.keys())

        # 1. Check field references point to existing entities
        for entity in self.entities:
            for field in entity.fields:
                if field.reference:
                    parts = field.reference.split(".")
                    if len(parts) != 2:
                        errors.append(
                            f"{entity.name}.{field.name}: reference '{field.reference}' "
                            f"must be 'EntityName.field_name'"
                        )
                        continue
                    ref_entity, ref_field = parts
                    if ref_entity not in entity_names:
                        errors.append(
                            f"{entity.name}.{field.name}: references unknown entity '{ref_entity}'"
                        )
                    elif ref_field not in entity_map[ref_entity].field_names():
                        errors.append(
                            f"{entity.name}.{field.name}: references unknown field "
                            f"'{ref_entity}.{ref_field}'"
                        )

        # 2. Check screens reference existing entities
        for screen in self.screens:
            if screen.entity and screen.entity not in entity_names:
                errors.append(
                    f"Screen '{screen.name}': references unknown entity '{screen.entity}'"
                )

        # 3. Check page routes are unique
        routes = [s.route for s in self.screens]
        seen_routes: set[str] = set()
        for r in routes:
            if r in seen_routes:
                errors.append(f"Duplicate screen route: '{r}'")
            seen_routes.add(r)

        # 4. Check API endpoints reference existing entities
        for ep in self.api.endpoints:
            if ep.entity and ep.entity not in entity_names:
                errors.append(
                    f"Endpoint '{ep.method} {ep.path}': references unknown entity '{ep.entity}'"
                )

        # 5. Check endpoint path uniqueness (method + path)
        ep_keys: set[str] = set()
        for ep in self.api.endpoints:
            key = f"{ep.method} {ep.path}"
            if key in ep_keys:
                errors.append(f"Duplicate endpoint: '{key}'")
            ep_keys.add(key)

        return errors

    def entity_names(self) -> set[str]:
        return {e.name for e in self.entities}

    def get_entity(self, name: str) -> EntitySpec | None:
        for e in self.entities:
            if e.name == name:
                return e
        return None


class ProjectMeta(BaseModel):
    """Project-level metadata."""
    name: str = Field(..., min_length=1, max_length=255)
    description: str = ""
    category: str = "general"


class APISpec(BaseModel):
    """API configuration."""
    prefix: str = "/api"
    endpoints: list[EndpointSpec] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Helpers for building specs from LLM output
# ---------------------------------------------------------------------------

def parse_spec(raw: dict) -> tuple[AppSpec | None, list[str]]:
    """Parse raw dict into AppSpec, returning (spec, errors).

    Returns (spec, []) on success, (None, errors) on failure.
    Performs both structural validation (Pydantic) and semantic validation
    (cross-entity references).
    """
    try:
        spec = AppSpec.model_validate(raw)
    except Exception as e:
        return None, [f"Schema validation failed: {e}"]

    ref_errors = spec.validate_references()
    if ref_errors:
        return spec, ref_errors

    return spec, []


def empty_spec(project_name: str, description: str = "", category: str = "general") -> AppSpec:
    """Create a minimal empty spec for a new project."""
    return AppSpec(
        project=ProjectMeta(name=project_name, description=description, category=category),
        entities=[],
        screens=[],
        api=APISpec(),
        auth=AuthSpec(),
    )
