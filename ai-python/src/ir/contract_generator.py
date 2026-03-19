"""Deterministic contract generation from IR — no LLM needed.

Generates:
1. Postgres CREATE TABLE statements
2. API endpoint contract (JSON)
3. TypeScript type definitions
"""

from __future__ import annotations

import re

from src.ir.schema import AppIR, Entity, EntityField, FieldType


# --- Type Mappings ---

_PG_TYPE_MAP: dict[FieldType, str] = {
    FieldType.UUID: "UUID DEFAULT gen_random_uuid()",
    FieldType.STRING: "VARCHAR(255)",
    FieldType.TEXT: "TEXT",
    FieldType.INTEGER: "INTEGER",
    FieldType.DECIMAL: "DECIMAL(12,2)",
    FieldType.BOOLEAN: "BOOLEAN DEFAULT false",
    FieldType.DATETIME: "TIMESTAMPTZ DEFAULT NOW()",
    FieldType.DATE: "DATE",
    FieldType.JSON: "JSONB DEFAULT '{}'::jsonb",
    FieldType.ENUM: "VARCHAR(50)",
}

_TS_TYPE_MAP: dict[FieldType, str] = {
    FieldType.UUID: "string",
    FieldType.STRING: "string",
    FieldType.TEXT: "string",
    FieldType.INTEGER: "number",
    FieldType.DECIMAL: "number",
    FieldType.BOOLEAN: "boolean",
    FieldType.DATETIME: "string",
    FieldType.DATE: "string",
    FieldType.JSON: "Record<string, unknown>",
    FieldType.ENUM: "string",
}


def _to_snake_case(name: str) -> str:
    """Convert PascalCase to snake_case."""
    s = re.sub(r'([A-Z])', r'_\1', name).lower().lstrip('_')
    return s


def _to_plural(name: str) -> str:
    """Simple English pluralization."""
    snake = _to_snake_case(name)
    if snake.endswith("s"):
        return snake + "es"
    if snake.endswith("y") and not snake.endswith(("ay", "ey", "oy", "uy")):
        return snake[:-1] + "ies"
    return snake + "s"


def _to_kebab_case(name: str) -> str:
    """Convert PascalCase to kebab-case."""
    return _to_snake_case(name).replace("_", "-")


# --- Postgres Schema ---

def generate_postgres_schema(ir: AppIR) -> str:
    """Generate Postgres CREATE TABLE statements from IR."""
    parts: list[str] = [
        "-- Auto-generated from IR. Do not edit manually.",
        "-- Use ALTER TABLE ... ADD COLUMN IF NOT EXISTS for evolution.",
        "",
    ]

    for entity in ir.entities:
        table_name = _to_plural(entity.name)
        columns: list[str] = []

        for field in entity.fields:
            col = _generate_column(field, ir)
            columns.append(col)

        # Auto-add tenant_id if not present
        field_names = {f.name for f in entity.fields}
        if "tenant_id" not in field_names:
            columns.append("    tenant_id UUID NOT NULL")
        if "created_at" not in field_names:
            columns.append("    created_at TIMESTAMPTZ DEFAULT NOW()")
        if "updated_at" not in field_names:
            columns.append("    updated_at TIMESTAMPTZ DEFAULT NOW()")

        parts.append(f"CREATE TABLE IF NOT EXISTS {table_name} (")
        parts.append(",\n".join(columns))
        parts.append(");")
        parts.append("")

    return "\n".join(parts)


def _generate_column(field: EntityField, ir: AppIR) -> str:
    """Generate a single column definition."""
    pg_type = _PG_TYPE_MAP.get(field.type, "TEXT")
    parts = [f"    {field.name} {pg_type}"]

    if field.primary:
        parts.append("PRIMARY KEY")
    if field.required and not field.primary:
        parts.append("NOT NULL")
    if field.unique:
        parts.append("UNIQUE")
    if field.ref:
        # Parse "EntityName.field_name"
        ref_parts = field.ref.split(".")
        if len(ref_parts) == 2:
            ref_table = _to_plural(ref_parts[0])
            ref_col = ref_parts[1]
            parts.append(f"REFERENCES {ref_table}({ref_col})")

    return " ".join(parts)


# --- API Contract ---

def generate_api_contract(ir: AppIR) -> dict:
    """Generate API endpoint contract from IR."""
    endpoints: list[dict] = []

    for entity in ir.entities:
        plural = _to_kebab_case(entity.name) + "s"
        if plural.endswith("ss"):
            plural = plural[:-1] + "es"
        base_path = f"/api/{plural}"
        entity_fields = [
            {"name": f.name, "type": f.type.value, "required": f.required}
            for f in entity.fields
            if not f.primary  # exclude primary key from request body
        ]

        endpoints.extend([
            {
                "method": "GET",
                "path": base_path,
                "description": f"List all {entity.name} records",
                "response": f"{entity.name}[]",
                "query_params": ["page", "limit", "search"],
            },
            {
                "method": "GET",
                "path": f"{base_path}/:id",
                "description": f"Get a single {entity.name} by ID",
                "response": entity.name,
            },
            {
                "method": "POST",
                "path": base_path,
                "description": f"Create a new {entity.name}",
                "body": entity_fields,
                "response": entity.name,
            },
            {
                "method": "PUT",
                "path": f"{base_path}/:id",
                "description": f"Update an existing {entity.name}",
                "body": entity_fields,
                "response": entity.name,
            },
            {
                "method": "DELETE",
                "path": f"{base_path}/:id",
                "description": f"Delete a {entity.name}",
                "response": "void",
            },
        ])

    return {
        "app_name": ir.app_name,
        "base_url": "/api",
        "endpoints": endpoints,
        "roles": ir.roles,
        "permissions": ir.permissions,
    }


# --- TypeScript Types ---

def generate_typescript_types(ir: AppIR) -> str:
    """Generate TypeScript type definitions from IR entities."""
    parts: list[str] = [
        "// Auto-generated from IR. Do not edit manually.",
        "",
    ]

    for entity in ir.entities:
        interface_lines: list[str] = [f"export interface {entity.name} {{"]
        for field in entity.fields:
            ts_type = _TS_TYPE_MAP.get(field.type, "unknown")
            if field.type == FieldType.ENUM and field.enum_values:
                ts_type = " | ".join(f'"{v}"' for v in field.enum_values)
            optional = "" if field.required or field.primary else "?"
            interface_lines.append(f"  {field.name}{optional}: {ts_type};")

        # Auto-add standard fields
        field_names = {f.name for f in entity.fields}
        if "created_at" not in field_names:
            interface_lines.append("  created_at?: string;")
        if "updated_at" not in field_names:
            interface_lines.append("  updated_at?: string;")

        interface_lines.append("}")
        parts.append("\n".join(interface_lines))
        parts.append("")

    return "\n".join(parts)
