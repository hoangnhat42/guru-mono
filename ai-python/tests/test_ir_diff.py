"""Tests for IR diff engine."""

from src.ir.schema import (
    AppIR, Entity, EntityField, FieldType,
    Screen, ScreenType, Workflow, WorkflowStep,
)
from src.ir.diff import diff_ir, IRDiff


def _base_ir() -> AppIR:
    return AppIR(
        app_name="Test",
        entities=[
            Entity(name="Product", fields=[
                EntityField(name="id", type=FieldType.UUID, primary=True),
                EntityField(name="name", type=FieldType.STRING, required=True),
                EntityField(name="price", type=FieldType.DECIMAL),
            ]),
            Entity(name="Supplier", fields=[
                EntityField(name="id", type=FieldType.UUID, primary=True),
                EntityField(name="name", type=FieldType.STRING, required=True),
            ]),
        ],
        screens=[
            Screen(name="ProductList", entity="Product", type=ScreenType.LIST),
            Screen(name="Dashboard", type=ScreenType.DASHBOARD),
        ],
        roles=["admin", "staff"],
        permissions={"admin": ["*"], "staff": ["Product:read"]},
    )


def test_no_changes():
    ir = _base_ir()
    diff = diff_ir(ir, ir)
    assert not diff.has_changes


def test_added_entity():
    old = _base_ir()
    new = _base_ir()
    new.entities.append(Entity(name="Category", fields=[
        EntityField(name="id", type=FieldType.UUID, primary=True),
    ]))
    diff = diff_ir(old, new)
    assert "Category" in diff.added_entities
    assert diff.has_changes


def test_removed_entity():
    old = _base_ir()
    new = _base_ir()
    new.entities = [e for e in new.entities if e.name != "Supplier"]
    diff = diff_ir(old, new)
    assert "Supplier" in diff.removed_entities


def test_added_field():
    old = _base_ir()
    new = _base_ir()
    new.entities[0].fields.append(EntityField(name="sku", type=FieldType.STRING, unique=True))
    diff = diff_ir(old, new)
    assert len(diff.modified_entities) == 1
    assert diff.modified_entities[0].name == "Product"
    assert "sku" in diff.modified_entities[0].added_fields


def test_removed_field():
    old = _base_ir()
    new = _base_ir()
    new.entities[0].fields = [f for f in new.entities[0].fields if f.name != "price"]
    diff = diff_ir(old, new)
    assert len(diff.modified_entities) == 1
    assert "price" in diff.modified_entities[0].removed_fields


def test_modified_field_type():
    old = _base_ir()
    new = _base_ir()
    # Change price from DECIMAL to INTEGER
    for f in new.entities[0].fields:
        if f.name == "price":
            f.type = FieldType.INTEGER
    diff = diff_ir(old, new)
    assert len(diff.modified_entities) == 1
    assert "price" in diff.modified_entities[0].modified_fields


def test_added_screen():
    old = _base_ir()
    new = _base_ir()
    new.screens.append(Screen(name="ProductForm", entity="Product", type=ScreenType.FORM))
    diff = diff_ir(old, new)
    assert "ProductForm" in diff.added_screens


def test_removed_screen():
    old = _base_ir()
    new = _base_ir()
    new.screens = [s for s in new.screens if s.name != "Dashboard"]
    diff = diff_ir(old, new)
    assert "Dashboard" in diff.removed_screens


def test_roles_changed():
    old = _base_ir()
    new = _base_ir()
    new.roles.append("viewer")
    diff = diff_ir(old, new)
    assert diff.roles_changed is True


def test_permissions_changed():
    old = _base_ir()
    new = _base_ir()
    new.permissions["staff"] = ["Product:read", "Product:update"]
    diff = diff_ir(old, new)
    assert diff.permissions_changed is True


def test_changed_entity_names():
    old = _base_ir()
    new = _base_ir()
    new.entities.append(Entity(name="Category", fields=[
        EntityField(name="id", type=FieldType.UUID, primary=True),
    ]))
    new.entities[0].fields.append(EntityField(name="sku", type=FieldType.STRING))
    diff = diff_ir(old, new)
    names = diff.changed_entity_names
    assert "Category" in names  # added
    assert "Product" in names  # modified


def test_workflow_changes():
    old = _base_ir()
    new = _base_ir()
    new.workflows = [Workflow(name="Approve", entity="Product", steps=[WorkflowStep(action="approve")])]
    diff = diff_ir(old, new)
    assert "Approve" in diff.added_workflows
