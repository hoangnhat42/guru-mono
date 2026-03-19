"""Tests for deterministic contract generation from IR."""

from src.ir.schema import AppIR, Entity, EntityField, FieldType, Screen, ScreenType
from src.ir.contract_generator import (
    generate_postgres_schema,
    generate_api_contract,
    generate_typescript_types,
    _to_snake_case,
    _to_plural,
)


def _make_simple_ir() -> AppIR:
    return AppIR(
        app_name="Test",
        entities=[
            Entity(
                name="Product",
                fields=[
                    EntityField(name="id", type=FieldType.UUID, primary=True),
                    EntityField(name="name", type=FieldType.STRING, required=True),
                    EntityField(name="price", type=FieldType.DECIMAL),
                    EntityField(name="quantity", type=FieldType.INTEGER, default=0),
                    EntityField(name="active", type=FieldType.BOOLEAN),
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
    )


# --- Helpers ---

def test_to_snake_case():
    assert _to_snake_case("PurchaseOrder") == "purchase_order"
    assert _to_snake_case("Product") == "product"
    assert _to_snake_case("UserRole") == "user_role"


def test_to_plural():
    assert _to_plural("Product") == "products"
    assert _to_plural("Category") == "categories"
    assert _to_plural("Address") == "addresses"


# --- Postgres Schema ---

def test_generate_schema_creates_tables():
    ir = _make_simple_ir()
    sql = generate_postgres_schema(ir)
    assert "CREATE TABLE IF NOT EXISTS products" in sql
    assert "CREATE TABLE IF NOT EXISTS suppliers" in sql


def test_generate_schema_field_types():
    ir = _make_simple_ir()
    sql = generate_postgres_schema(ir)
    assert "id UUID" in sql
    assert "name VARCHAR(255)" in sql
    assert "price DECIMAL(12,2)" in sql
    assert "quantity INTEGER" in sql
    assert "active BOOLEAN" in sql


def test_generate_schema_constraints():
    ir = _make_simple_ir()
    sql = generate_postgres_schema(ir)
    assert "PRIMARY KEY" in sql
    assert "NOT NULL" in sql


def test_generate_schema_auto_adds_timestamps():
    ir = _make_simple_ir()
    sql = generate_postgres_schema(ir)
    assert "created_at TIMESTAMPTZ" in sql
    assert "updated_at TIMESTAMPTZ" in sql
    assert "tenant_id UUID NOT NULL" in sql


def test_generate_schema_foreign_key():
    ir = AppIR(
        app_name="Test",
        entities=[
            Entity(name="Supplier", fields=[EntityField(name="id", type=FieldType.UUID, primary=True)]),
            Entity(name="Product", fields=[
                EntityField(name="id", type=FieldType.UUID, primary=True),
                EntityField(name="supplier_id", type=FieldType.UUID, ref="Supplier.id"),
            ]),
        ],
    )
    sql = generate_postgres_schema(ir)
    assert "REFERENCES suppliers(id)" in sql


# --- API Contract ---

def test_generate_api_contract_crud():
    ir = _make_simple_ir()
    contract = generate_api_contract(ir)
    assert contract["app_name"] == "Test"
    endpoints = contract["endpoints"]
    # 5 CRUD endpoints per entity × 2 entities = 10
    assert len(endpoints) == 10


def test_generate_api_contract_paths():
    ir = _make_simple_ir()
    contract = generate_api_contract(ir)
    paths = [e["path"] for e in contract["endpoints"]]
    assert "/api/products" in paths
    assert "/api/products/:id" in paths
    assert "/api/suppliers" in paths


def test_generate_api_contract_methods():
    ir = _make_simple_ir()
    contract = generate_api_contract(ir)
    product_endpoints = [e for e in contract["endpoints"] if "product" in e["path"]]
    methods = {e["method"] for e in product_endpoints}
    assert methods == {"GET", "POST", "PUT", "DELETE"}


# --- TypeScript Types ---

def test_generate_typescript_types():
    ir = _make_simple_ir()
    ts = generate_typescript_types(ir)
    assert "export interface Product {" in ts
    assert "export interface Supplier {" in ts


def test_generate_typescript_field_types():
    ir = _make_simple_ir()
    ts = generate_typescript_types(ir)
    assert "id: string;" in ts  # uuid → string
    assert "name: string;" in ts
    assert "price?: number;" in ts  # decimal, not required → optional
    assert "quantity?: number;" in ts


def test_generate_typescript_enum_type():
    ir = AppIR(
        app_name="Test",
        entities=[
            Entity(name="Order", fields=[
                EntityField(name="id", type=FieldType.UUID, primary=True),
                EntityField(name="status", type=FieldType.ENUM, enum_values=["pending", "shipped", "delivered"]),
            ]),
        ],
    )
    ts = generate_typescript_types(ir)
    assert '"pending" | "shipped" | "delivered"' in ts


def test_generate_typescript_auto_timestamps():
    ir = _make_simple_ir()
    ts = generate_typescript_types(ir)
    assert "created_at?: string;" in ts
    assert "updated_at?: string;" in ts


def test_empty_ir():
    ir = AppIR(app_name="Empty")
    sql = generate_postgres_schema(ir)
    contract = generate_api_contract(ir)
    ts = generate_typescript_types(ir)
    assert "CREATE TABLE" not in sql
    assert contract["endpoints"] == []
    assert "interface" not in ts
