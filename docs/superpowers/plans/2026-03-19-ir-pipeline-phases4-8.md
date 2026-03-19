# GURU IR Pipeline — Phases 4-8 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform GURU from single-shot LLM generation into a contract-first pipeline: User prompt → IR (structured JSON) → Schema + API contract → Code generation from contract → Validation. This eliminates FE↔BE mismatches and enables incremental updates.

**Architecture:** The BA phase now produces an IR (Intermediate Representation) JSON instead of free-text analysis. A new Schema/Contract Agent converts IR into Postgres schema + API contract. Frontend and Backend generators consume the contract. The PhaseManager evolves into a formal state machine with user approval gates. Security rules are baked into prompts and auto-generated middleware.

**Tech Stack:** Python 3.12, FastAPI, asyncio, pydantic, pytest, structlog. All changes in `ai-python/`.

**Spec:** `docs/superpowers/specs/2026-03-19-autofix-pipeline-design.md` (Layers 4-7)

---

## Phase 4: IR Schema + Contract Generation

### Task 1: Define IR JSON Schema with Pydantic Models

**Files:**
- Create: `ai-python/src/ir/schema.py`
- Create: `ai-python/tests/test_ir_schema.py`

- [ ] **Step 1: Create `ai-python/src/ir/__init__.py`**

Empty init file.

- [ ] **Step 2: Write tests for IR schema validation**

Create `ai-python/tests/test_ir_schema.py` — test that valid IR parses correctly, invalid IR raises ValidationError, and edge cases (empty entities, no workflows) are handled.

Test cases:
- Valid IR with entities, screens, workflows, roles, permissions → parses OK
- Entity with missing required field (name) → ValidationError
- Screen referencing non-existent entity → warning
- Empty IR (no entities) → valid but with warning
- Field types validated (string, integer, decimal, uuid, boolean, datetime, text, json)

- [ ] **Step 3: Create IR Pydantic models**

Create `ai-python/src/ir/schema.py`:

```python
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
    JSON = "json"
    DATE = "date"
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
    features: list[str] = Field(default_factory=list)  # ["search", "filter", "sort", "pagination", "export"]
    mode: str | None = None  # "create_edit", "create_only", "edit_only" for forms


class WorkflowStep(BaseModel):
    action: str  # e.g. "validate_quantity", "update_stock", "send_notification"
    on_fail: str = "reject"  # "reject", "skip", "retry"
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
    # permissions format: {"admin": ["*"], "staff": ["Product:read", "Product:update"]}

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

        # Store warnings as model attribute for downstream use
        if warnings:
            self.__dict__["_validation_warnings"] = warnings

        return self

    @property
    def validation_warnings(self) -> list[str]:
        return self.__dict__.get("_validation_warnings", [])
```

- [ ] **Step 4: Run tests**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/ai-python && python -m pytest tests/test_ir_schema.py -v`

- [ ] **Step 5: Commit**

```bash
git add ai-python/src/ir/ ai-python/tests/test_ir_schema.py
git commit -m "feat(ai): add IR (Intermediate Representation) Pydantic schema"
```

---

### Task 2: Create IR Parser — Extract IR from LLM Response

**Files:**
- Create: `ai-python/src/ir/parser.py`
- Create: `ai-python/tests/test_ir_parser.py`

The BA Agent will output IR JSON inside a `<guru-ir>` tag. We need a parser to extract it.

- [ ] **Step 1: Add `<guru-ir>` tag to guru-tag parser**

Modify `ai-python/src/tools/parser.py`:
- Add regex: `GURU_IR_RE = re.compile(r'<guru-ir>(.*?)</guru-ir>', re.DOTALL)`
- Add `ir_json: str` field to `ProcessedResponse`
- Parse `<guru-ir>` content in `parse_guru_tags()`
- Strip `<guru-ir>` from cleaned_content

- [ ] **Step 2: Create IR parser module**

Create `ai-python/src/ir/parser.py` that:
- Takes raw JSON string from `<guru-ir>` tag
- Validates against `AppIR` Pydantic model
- Returns parsed `AppIR` or error with details
- Handles common LLM JSON issues (trailing commas, comments)

- [ ] **Step 3: Write tests for IR parser**

Test cases:
- Valid `<guru-ir>` JSON → parsed AppIR
- Invalid JSON → error with details
- No `<guru-ir>` tag → None
- `<guru-ir>` with markdown code fences → still parses

- [ ] **Step 4: Run tests**

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(ai): add guru-ir tag parsing and IR validation"
```

---

### Task 3: Create Schema/Contract Generator

**Files:**
- Create: `ai-python/src/ir/contract_generator.py`
- Create: `ai-python/tests/test_contract_generator.py`

Deterministic (no LLM) generation of Postgres schema + API contract from IR.

- [ ] **Step 1: Write tests**

Test cases:
- Entity with basic fields → CREATE TABLE SQL with correct types
- Entity with foreign key → REFERENCES clause
- Entity with unique constraint → UNIQUE clause
- API contract from entity → CRUD endpoints (GET list, GET detail, POST, PUT, DELETE)
- Full IR → complete schema.sql + api_contract.json

- [ ] **Step 2: Create contract generator**

Create `ai-python/src/ir/contract_generator.py`:

```python
def generate_postgres_schema(ir: AppIR) -> str:
    """Generate Postgres CREATE TABLE statements from IR."""
    # Maps FieldType to Postgres type
    # Adds tenant_id, created_at, updated_at automatically
    # Uses CREATE TABLE IF NOT EXISTS
    # Adds foreign key constraints

def generate_api_contract(ir: AppIR) -> dict:
    """Generate API contract (endpoint definitions) from IR."""
    # For each entity: GET /api/{plural}, GET /api/{plural}/:id, POST, PUT, DELETE
    # Includes request/response schemas derived from entity fields
    # Includes TypeScript types for frontend

def generate_typescript_types(ir: AppIR) -> str:
    """Generate shared TypeScript type definitions from IR."""
    # Maps FieldType to TypeScript type
    # Generates interface per entity
```

- [ ] **Step 3: Run tests + commit**

---

### Task 4: Update BA Phase to Produce IR

**Files:**
- Modify: `ai-python/instructions/guru_core.txt` (BA phase section)
- Create: `ai-python/instructions/context/ir_schema.md`
- Modify: `ai-python/src/prompts/context_builder.py`

- [ ] **Step 1: Create IR schema reference for prompt injection**

Create `ai-python/instructions/context/ir_schema.md` — documents the IR JSON format for the LLM.

- [ ] **Step 2: Update BA phase instructions in guru_core.txt**

Change BA phase output from free-text to structured IR JSON inside `<guru-ir>` tags:

```
In the BA phase, after analyzing requirements, output a <guru-ir> tag containing the IR JSON:

<guru-ir>
{
  "app_name": "Inventory Management",
  "entities": [...],
  "screens": [...],
  "workflows": [...],
  "roles": [...],
  "permissions": {...}
}
</guru-ir>
```

- [ ] **Step 3: Update phase-specific context in context_builder.py**

When phase is "ba", inject IR schema reference into context.

- [ ] **Step 4: Commit**

---

### Task 5: Integrate IR Into Pipeline

**Files:**
- Modify: `ai-python/src/llm/pipeline.py`
- Create: `ai-python/src/ir/store.py`

- [ ] **Step 1: Create IR store**

Create `ai-python/src/ir/store.py` — stores IR per container via BackendGoClient:
- `save_ir(container_id, ir: AppIR)` → writes to `.guru/ir.json` in container
- `load_ir(container_id)` → reads and validates
- `save_contract(container_id, schema_sql, api_contract, ts_types)` → writes generated artifacts

- [ ] **Step 2: Integrate into pipeline**

After guru-tag parsing, if IR JSON is found:
1. Parse and validate IR
2. Generate schema + contract + types
3. Store in container
4. Inject contract into context for subsequent phases (design_frontend, backend)

- [ ] **Step 3: Commit**

---

## Phase 5: State Machine Orchestration

### Task 6: Implement Formal State Machine

**Files:**
- Create: `ai-python/src/pipeline/state_machine.py`
- Create: `ai-python/tests/test_state_machine.py`
- Modify: `ai-python/src/pipeline/phase_manager.py`

- [ ] **Step 1: Define states and transitions**

States: DRAFT_SPEC → CONFIRMED_SPEC → SCHEMA_READY → FE_GENERATING → FE_READY → BE_GENERATING → BE_READY → INTEGRATING → VALIDATED → DEPLOYED

Each state has:
- `entry_conditions`: what must be true to enter
- `exit_conditions`: what must be true to leave
- `auto_advance`: whether to advance automatically
- `requires_approval`: whether user must approve

- [ ] **Step 2: Create StateMachine class**

```python
class ProjectStateMachine:
    """Formal state machine for project generation lifecycle."""

    async def can_transition(self, from_state, to_state, context) -> bool:
    async def transition(self, container_id, to_state) -> None:
    async def get_current_state(self, container_id) -> str:
    async def handle_approval(self, container_id) -> str:  # returns next state
```

- [ ] **Step 3: Add user approval gates**

At DRAFT_SPEC → CONFIRMED_SPEC and SCHEMA_READY → FE_GENERATING:
- Emit "approval_required" event to frontend
- Wait for user response
- Show human-readable summary (not raw JSON)

- [ ] **Step 4: Integrate with existing PhaseManager**

Extend `PhaseManager` to delegate to `ProjectStateMachine` for state tracking while preserving backward compatibility with existing `<guru-phase-complete>` tags.

- [ ] **Step 5: Tests + commit**

---

### Task 7: Update Frontend for Approval Gates

**Files:**
- Modify: `frontend-react/src/app/projects/components/WorkspaceDashboard.tsx`
- Modify event handling for new `approval_required` SSE event type

- [ ] **Step 1: Add approval UI component**

When `approval_required` event received:
- Show a card summarizing what was analyzed (entities, screens, workflows)
- "Approve" / "Request Changes" buttons
- On approve → send approval message to backend
- On request changes → open chat with prefilled suggestion

- [ ] **Step 2: Commit**

---

## Phase 6: Security Rules

### Task 8: Add Security Rules to System Prompt

**Files:**
- Create: `ai-python/instructions/context/security_rules.md`
- Modify: `ai-python/instructions/guru_core.txt`
- Modify: `ai-python/src/prompts/instruction_loader.py`

- [ ] **Step 1: Create security rules context file**

```markdown
# Security Rules (Non-Negotiable)

- All SQL queries MUST use parameterized queries ($1, $2...). Never string concatenation.
- All user input MUST be validated with zod on frontend and validator.v10 on backend.
- Authentication: JWT with refresh tokens. Use httpOnly cookies, not localStorage.
- Authorization: Every API endpoint MUST check user role before processing.
- CORS: Whitelist specific origins only. Never use "*" in production.
- Rate limiting: All public endpoints must have rate limits.
- Secrets: NEVER hardcode API keys, passwords, or tokens. Use environment variables.
- File uploads: Validate file type and size server-side.
- SQL migrations: Use CREATE TABLE IF NOT EXISTS + ALTER TABLE ADD COLUMN IF NOT EXISTS.
- Never DROP TABLE or DROP COLUMN without explicit user confirmation.
```

- [ ] **Step 2: Add to guru_core.txt**

Add a short SECURITY section referencing these rules.

- [ ] **Step 3: Add trigger keywords**

- [ ] **Step 4: Commit**

---

### Task 9: Auto-Generate Security Middleware from IR

**Files:**
- Create: `ai-python/src/ir/security_generator.py`
- Create: `ai-python/tests/test_security_generator.py`

- [ ] **Step 1: Create security generator**

Given IR roles + permissions:
- Generate Go JWT middleware template
- Generate RBAC middleware (role → allowed endpoints)
- Generate input validation from entity field constraints
- Generate CORS config

- [ ] **Step 2: Tests + commit**

---

## Phase 7: Block-Level Regeneration

### Task 10: Create File Mapping System

**Files:**
- Create: `ai-python/src/ir/file_mapping.py`
- Create: `ai-python/tests/test_file_mapping.py`

- [ ] **Step 1: Create file mapping**

Maps IR entities/screens to generated file paths:

```python
def build_file_mapping(ir: AppIR) -> dict[str, list[str]]:
    """Map each IR entity to the files it generates."""
    # Returns: {"Product": ["src/pages/ProductList.tsx", "src/pages/ProductForm.tsx",
    #           "src/hooks/useProducts.ts", "src/types/product.ts",
    #           "backend/migrations/001_products.sql", ...]}
```

- [ ] **Step 2: Tests + commit**

---

### Task 11: Implement IR Diff + Selective Regeneration

**Files:**
- Create: `ai-python/src/ir/diff.py`
- Create: `ai-python/tests/test_ir_diff.py`

- [ ] **Step 1: Create IR diff module**

```python
def diff_ir(old: AppIR, new: AppIR) -> IRDiff:
    """Compare two IR versions and return structured changes."""
    # Returns: added entities, removed entities, modified entities (with field-level diff)
    # + added/removed/modified screens, workflows

def affected_files(diff: IRDiff, file_mapping: dict) -> set[str]:
    """Given an IR diff, return which files need regeneration."""
```

- [ ] **Step 2: Integrate into pipeline**

When user requests a change:
1. Load existing IR
2. LLM produces updated IR
3. Diff old vs new
4. Determine affected files
5. Regenerate ONLY those files
6. Skip unaffected files

- [ ] **Step 3: Tests + commit**

---

## Phase 8: Security Scan Agent

### Task 12: Create Post-Generation Security Scanner

**Files:**
- Create: `ai-python/src/security/scanner.py`
- Create: `ai-python/tests/test_security_scanner.py`

- [ ] **Step 1: Create scanner**

Runs after code generation, before deployment:
- Scan for hardcoded secrets (regex: API keys, passwords, tokens)
- Scan for SQL injection patterns (string concatenation in queries)
- Scan for missing auth middleware on API routes
- Scan for missing input validation

Returns: list of findings with severity (critical/warning/info)

- [ ] **Step 2: Integrate into pipeline**

After build check passes:
- Run security scan
- If critical findings → block deployment, feed to LLM for fix
- If warning findings → log but allow

- [ ] **Step 3: Tests + commit**

---

## Implementation Order

| Task | Phase | Effort | Dependencies |
|------|-------|--------|-------------|
| 1. IR Schema | 4 | 1 day | None |
| 2. IR Parser | 4 | 1 day | Task 1 |
| 3. Contract Generator | 4 | 2 days | Task 1 |
| 4. Update BA Phase | 4 | 1 day | Tasks 1-3 |
| 5. Pipeline Integration | 4 | 2 days | Tasks 1-4 |
| 6. State Machine | 5 | 3 days | Task 5 |
| 7. Approval UI | 5 | 2 days | Task 6 |
| 8. Security Rules | 6 | 0.5 day | None |
| 9. Security Middleware Gen | 6 | 2 days | Tasks 1, 3 |
| 10. File Mapping | 7 | 1 day | Tasks 1, 3 |
| 11. IR Diff + Selective Regen | 7 | 3 days | Tasks 5, 10 |
| 12. Security Scanner | 8 | 2 days | None |

**Total estimated: ~3 weeks of focused work**

Tasks 1, 8, 12 can be parallelized (no dependencies).
Tasks 2-5 are sequential (each builds on previous).
Tasks 6-7 depend on Phase 4 completion.
Tasks 9-11 depend on Phase 4 completion.
