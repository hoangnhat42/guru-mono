"""IR storage — persists IR and generated contracts per container."""

from __future__ import annotations

import json

import structlog

from src.clients.backend_go import BackendGoClient
from src.ir.contract_generator import (
    generate_api_contract,
    generate_postgres_schema,
    generate_typescript_types,
)
from src.ir.parser import parse_ir_json
from src.ir.schema import AppIR

logger = structlog.get_logger()

# Storage paths within the container
IR_PATH = ".guru/ir.json"
SCHEMA_PATH = ".guru/schema.sql"
CONTRACT_PATH = ".guru/api_contract.json"
TYPES_PATH = ".guru/types.ts"


class IRStore:
    """Persist and retrieve IR and generated artifacts per container."""

    def __init__(self, backend_client: BackendGoClient) -> None:
        self._backend = backend_client

    async def save_ir(
        self,
        container_id: str,
        ir: AppIR,
        auth_token: str = "",
    ) -> None:
        """Save IR JSON to container."""
        ir_json = ir.model_dump_json(indent=2)
        await self._backend.write_file(container_id, IR_PATH, ir_json, auth_token)
        logger.info("ir_saved", container_id=container_id, entities=len(ir.entities))

    async def load_ir(
        self,
        container_id: str,
        auth_token: str = "",
    ) -> AppIR | None:
        """Load and validate IR from container. Returns None if not found."""
        content = await self._backend.get_file_content(container_id, IR_PATH, auth_token)
        if not content:
            return None

        ir, errors = parse_ir_json(content)
        if errors and ir is None:
            logger.warning("ir_load_failed", container_id=container_id, errors=errors)
            return None

        return ir

    async def generate_and_save_contracts(
        self,
        container_id: str,
        ir: AppIR,
        auth_token: str = "",
    ) -> dict[str, str]:
        """Generate schema, API contract, and types from IR, save to container.

        Returns dict of {path: content} for all generated artifacts.
        """
        schema_sql = generate_postgres_schema(ir)
        api_contract = generate_api_contract(ir)
        ts_types = generate_typescript_types(ir)

        contract_json = json.dumps(api_contract, indent=2, ensure_ascii=False)

        # Write all artifacts to container
        await self._backend.write_file(container_id, SCHEMA_PATH, schema_sql, auth_token)
        await self._backend.write_file(container_id, CONTRACT_PATH, contract_json, auth_token)
        await self._backend.write_file(container_id, TYPES_PATH, ts_types, auth_token)

        logger.info(
            "contracts_generated",
            container_id=container_id,
            schema_lines=schema_sql.count("\n"),
            endpoints=len(api_contract.get("endpoints", [])),
            types=len(ir.entities),
        )

        return {
            SCHEMA_PATH: schema_sql,
            CONTRACT_PATH: contract_json,
            TYPES_PATH: ts_types,
        }

    async def load_contract_context(
        self,
        container_id: str,
        auth_token: str = "",
    ) -> str:
        """Load generated contracts as context string for injection into system prompt.

        Returns formatted string with schema, API contract, and types.
        Used during design_frontend and backend phases.
        """
        parts: list[str] = []

        schema = await self._backend.get_file_content(container_id, SCHEMA_PATH, auth_token)
        if schema:
            parts.append(f"\n--- DATABASE SCHEMA ---\n```sql\n{schema}\n```\n")

        contract = await self._backend.get_file_content(container_id, CONTRACT_PATH, auth_token)
        if contract:
            parts.append(f"\n--- API CONTRACT ---\n```json\n{contract}\n```\n")

        types = await self._backend.get_file_content(container_id, TYPES_PATH, auth_token)
        if types:
            parts.append(f"\n--- TYPESCRIPT TYPES ---\n```typescript\n{types}\n```\n")

        if not parts:
            return ""

        return "\n--- GENERATED CONTRACTS (from IR) ---\n" + "\n".join(parts)
