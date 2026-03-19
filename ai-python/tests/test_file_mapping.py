"""Tests for IR file mapping system."""

from src.ir.schema import (
    AppIR, Entity, EntityField, FieldType,
    Screen, ScreenType,
)
from src.ir.file_mapping import build_file_mapping, affected_files_from_entities


def _make_ir() -> AppIR:
    return AppIR(
        app_name="Inventory",
        entities=[
            Entity(
                name="Product",
                fields=[
                    EntityField(name="id", type=FieldType.UUID, primary=True),
                    EntityField(name="name", type=FieldType.STRING, required=True),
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
            Screen(name="ProductList", entity="Product", type=ScreenType.LIST),
            Screen(name="ProductForm", entity="Product", type=ScreenType.FORM),
            Screen(name="SupplierList", entity="Supplier", type=ScreenType.LIST),
            Screen(name="Dashboard", type=ScreenType.DASHBOARD),
        ],
    )


def test_build_mapping_has_all_entities():
    ir = _make_ir()
    mapping = build_file_mapping(ir)
    assert "Product" in mapping
    assert "Supplier" in mapping
    assert "_shared" in mapping


def test_entity_mapping_includes_backend_files():
    ir = _make_ir()
    mapping = build_file_mapping(ir)
    product_files = mapping["Product"]
    assert "backend/migrations/product.sql" in product_files


def test_entity_mapping_includes_frontend_files():
    ir = _make_ir()
    mapping = build_file_mapping(ir)
    product_files = mapping["Product"]
    assert "src/types/product.ts" in product_files
    assert "src/hooks/useProduct.ts" in product_files


def test_screens_mapped_to_entity():
    ir = _make_ir()
    mapping = build_file_mapping(ir)
    product_files = mapping["Product"]
    assert "src/pages/ProductList.tsx" in product_files
    assert "src/pages/ProductForm.tsx" in product_files


def test_dashboard_in_shared():
    ir = _make_ir()
    mapping = build_file_mapping(ir)
    shared = mapping["_shared"]
    assert "src/pages/Dashboard.tsx" in shared


def test_shared_includes_routing():
    ir = _make_ir()
    mapping = build_file_mapping(ir)
    shared = mapping["_shared"]
    assert "src/App.tsx" in shared


def test_affected_files_single_entity():
    ir = _make_ir()
    mapping = build_file_mapping(ir)
    files = affected_files_from_entities({"Product"}, mapping)
    assert "src/pages/ProductList.tsx" in files
    assert "src/types/product.ts" in files
    # Should NOT include Supplier files
    assert "src/types/supplier.ts" not in files


def test_affected_files_includes_shared():
    ir = _make_ir()
    mapping = build_file_mapping(ir)
    files = affected_files_from_entities({"Product"}, mapping)
    assert "src/App.tsx" in files  # shared always included


def test_affected_files_multiple_entities():
    ir = _make_ir()
    mapping = build_file_mapping(ir)
    files = affected_files_from_entities({"Product", "Supplier"}, mapping)
    assert "src/types/product.ts" in files
    assert "src/types/supplier.ts" in files


def test_affected_files_empty_set():
    ir = _make_ir()
    mapping = build_file_mapping(ir)
    files = affected_files_from_entities(set(), mapping)
    assert len(files) == 0


def test_empty_ir():
    ir = AppIR(app_name="Empty")
    mapping = build_file_mapping(ir)
    assert "_shared" in mapping
    assert "src/App.tsx" in mapping["_shared"]
