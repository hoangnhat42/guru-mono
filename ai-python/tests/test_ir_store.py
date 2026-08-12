"""Tests for IR store."""

import json
from unittest.mock import AsyncMock

import pytest

from src.ir.schema import AppIR, Entity, EntityField, FieldType
from src.ir.store import IRStore, IR_PATH, SCHEMA_PATH, CONTRACT_PATH, TYPES_PATH


@pytest.fixture
def backend_client():
    client = AsyncMock()
    client.write_file.return_value = {"success": True}
    return client


@pytest.fixture
def store(backend_client):
    return IRStore(backend_client)


def _make_ir() -> AppIR:
    return AppIR(
        app_name="Test",
        entities=[
            Entity(name="Product", fields=[
                EntityField(name="id", type=FieldType.UUID, primary=True),
                EntityField(name="name", type=FieldType.STRING, required=True),
            ]),
        ],
    )


@pytest.mark.asyncio
async def test_save_ir(store, backend_client):
    ir = _make_ir()
    await store.save_ir("ctr-1", ir)
    backend_client.write_file.assert_awaited_once()
    call_args = backend_client.write_file.call_args
    assert call_args.args[1] == IR_PATH
    # Content should be valid JSON
    saved_json = call_args.args[2]
    data = json.loads(saved_json)
    assert data["app_name"] == "Test"


@pytest.mark.asyncio
async def test_load_ir_found(store, backend_client):
    ir = _make_ir()
    backend_client.get_file_content.return_value = ir.model_dump_json()
    loaded = await store.load_ir("ctr-1")
    assert loaded is not None
    assert loaded.app_name == "Test"


@pytest.mark.asyncio
async def test_load_ir_not_found(store, backend_client):
    backend_client.get_file_content.return_value = ""
    loaded = await store.load_ir("ctr-1")
    assert loaded is None


@pytest.mark.asyncio
async def test_generate_and_save_contracts(store, backend_client):
    ir = _make_ir()
    artifacts = await store.generate_and_save_contracts("ctr-1", ir)
    assert SCHEMA_PATH in artifacts
    assert CONTRACT_PATH in artifacts
    assert TYPES_PATH in artifacts
    # Should have written 3 files
    assert backend_client.write_file.await_count == 3
    # Schema should contain CREATE TABLE
    assert "CREATE TABLE" in artifacts[SCHEMA_PATH]
    # Contract should be valid JSON
    contract = json.loads(artifacts[CONTRACT_PATH])
    assert contract["app_name"] == "Test"
    # Types should contain interface
    assert "interface Product" in artifacts[TYPES_PATH]


@pytest.mark.asyncio
async def test_load_contract_context(store, backend_client):
    backend_client.get_file_content.side_effect = [
        "CREATE TABLE IF NOT EXISTS products (...);",
        '{"app_name": "Test", "endpoints": []}',
        "export interface Product { id: string; }",
    ]
    ctx = await store.load_contract_context("ctr-1")
    assert "DATABASE SCHEMA" in ctx
    assert "API CONTRACT" in ctx
    assert "TYPESCRIPT TYPES" in ctx


@pytest.mark.asyncio
async def test_load_contract_context_empty(store, backend_client):
    backend_client.get_file_content.return_value = ""
    ctx = await store.load_contract_context("ctr-1")
    assert ctx == ""
