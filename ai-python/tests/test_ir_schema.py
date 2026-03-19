"""Tests for IR Pydantic schema."""

import pytest
from pydantic import ValidationError

from src.ir.schema import AppIR, Entity, EntityField, FieldType, Screen, ScreenType, Workflow, WorkflowStep


def test_valid_full_ir():
    """Full IR with entities, screens, workflows parses correctly."""
    ir = AppIR(
        app_name="Inventory Management",
        description="Manage products and suppliers",
        entities=[
            Entity(
                name="Product",
                fields=[
                    EntityField(name="id", type=FieldType.UUID, primary=True),
                    EntityField(name="name", type=FieldType.STRING, required=True),
                    EntityField(name="sku", type=FieldType.STRING, unique=True),
                    EntityField(name="price", type=FieldType.DECIMAL),
                    EntityField(name="quantity", type=FieldType.INTEGER, default=0),
                    EntityField(name="supplier_id", type=FieldType.UUID, ref="Supplier.id"),
                ],
            ),
            Entity(
                name="Supplier",
                fields=[
                    EntityField(name="id", type=FieldType.UUID, primary=True),
                    EntityField(name="name", type=FieldType.STRING, required=True),
                ],
            ),
        ],
        screens=[
            Screen(name="ProductList", entity="Product", type=ScreenType.LIST, features=["search", "filter"]),
            Screen(name="ProductForm", entity="Product", type=ScreenType.FORM, mode="create_edit"),
            Screen(name="Dashboard", type=ScreenType.DASHBOARD),
        ],
        workflows=[
            Workflow(
                name="StockMovement",
                entity="Product",
                trigger="manual",
                steps=[
                    WorkflowStep(action="validate_quantity", on_fail="reject"),
                    WorkflowStep(action="update_stock", use_transaction=True),
                ],
            ),
        ],
        roles=["admin", "warehouse_staff", "viewer"],
        permissions={
            "admin": ["*"],
            "warehouse_staff": ["Product:read", "Product:update"],
            "viewer": ["Product:read"],
        },
    )
    assert ir.app_name == "Inventory Management"
    assert len(ir.entities) == 2
    assert len(ir.screens) == 3
    assert len(ir.workflows) == 1
    assert len(ir.validation_warnings) == 0


def test_minimal_ir():
    """Minimal IR with just app_name is valid."""
    ir = AppIR(app_name="Empty App")
    assert ir.app_name == "Empty App"
    assert ir.entities == []
    assert ir.roles == ["admin"]


def test_entity_field_types():
    """All field types are accepted."""
    for ft in FieldType:
        field = EntityField(name="test", type=ft)
        assert field.type == ft


def test_invalid_field_type():
    """Invalid field type raises error."""
    with pytest.raises(ValidationError):
        EntityField(name="test", type="invalid_type")


def test_screen_references_unknown_entity():
    """Screen referencing non-existent entity produces warning."""
    ir = AppIR(
        app_name="Test",
        entities=[Entity(name="Product", fields=[EntityField(name="id", type=FieldType.UUID)])],
        screens=[Screen(name="OrderList", entity="Order", type=ScreenType.LIST)],
    )
    assert len(ir.validation_warnings) == 1
    assert "Order" in ir.validation_warnings[0]


def test_workflow_references_unknown_entity():
    """Workflow referencing non-existent entity produces warning."""
    ir = AppIR(
        app_name="Test",
        entities=[Entity(name="Product", fields=[EntityField(name="id", type=FieldType.UUID)])],
        workflows=[Workflow(name="Process", entity="Order", steps=[WorkflowStep(action="do")])],
    )
    assert len(ir.validation_warnings) == 1
    assert "Order" in ir.validation_warnings[0]


def test_dashboard_screen_no_entity():
    """Dashboard screen with no entity is valid."""
    ir = AppIR(
        app_name="Test",
        screens=[Screen(name="Dashboard", type=ScreenType.DASHBOARD)],
    )
    assert len(ir.validation_warnings) == 0


def test_foreign_key_ref():
    """Foreign key reference format is stored correctly."""
    field = EntityField(name="supplier_id", type=FieldType.UUID, ref="Supplier.id")
    assert field.ref == "Supplier.id"


def test_enum_field():
    """Enum field with values."""
    field = EntityField(name="status", type=FieldType.ENUM, enum_values=["active", "inactive", "archived"])
    assert field.enum_values == ["active", "inactive", "archived"]


def test_ir_from_json():
    """Parse IR from JSON dict (simulates LLM output)."""
    data = {
        "app_name": "CRM",
        "entities": [
            {
                "name": "Contact",
                "fields": [
                    {"name": "id", "type": "uuid", "primary": True},
                    {"name": "name", "type": "string", "required": True},
                    {"name": "email", "type": "string"},
                ],
            }
        ],
        "screens": [
            {"name": "ContactList", "entity": "Contact", "type": "list"},
        ],
    }
    ir = AppIR(**data)
    assert ir.app_name == "CRM"
    assert ir.entities[0].name == "Contact"
    assert ir.entities[0].fields[0].type == FieldType.UUID
