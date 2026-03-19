# GURU Stable Generation Pipeline — Design Spec

## Problem

GURU serves non-technical end users who cannot debug errors. Current pipeline has two fundamental issues:

1. **No error recovery**: LLM generates code → executes guru-tags → done. No validation, no build check, no auto-fix. Users see broken apps.
2. **No structured contract**: LLM goes directly from user prompt to code in a single shot. No intermediate representation, no schema/API contract. This causes FE↔BE mismatches, hallucinated APIs, and makes incremental changes impossible without full regeneration.

These are the same problems that v0, Lovable, and Base44 solved to achieve production-grade output.

## Goals

1. **Short-term (Layers 1-3)**: Achieve >95% build success rate with zero build errors visible to end users.
2. **Mid-term (Layers 4-5)**: Eliminate FE↔BE mismatches via IR contract-first generation with state machine orchestration.
3. **Long-term (Layers 6-7)**: Auto-generated security, block-level regeneration, incremental updates without full regen.

## Solution: 3-Layer Defense

### Layer 1: Constrained Stack + Component Catalog

**Reduce errors at the source by limiting what the model can produce.**

#### 1.1 Dependency Whitelist

Lock generated code to an approved set of packages. Add to system prompt:

```
ALLOWED DEPENDENCIES (use ONLY these):

# Core
react, react-dom, react-router-dom

# Styling
tailwindcss, @tailwindcss/vite, tailwind-merge, clsx

# UI Components
lucide-react, framer-motion, sonner

# Data
axios, @tanstack/react-query, zustand

# Utilities
date-fns, zod, react-hook-form

# Charts
recharts

ANY package not in this list is FORBIDDEN. Use alternatives from this list or implement with plain code.
```

#### 1.2 Component Catalog

Inject a reference of all available shadcn/ui components into the system prompt so the model picks from real components:

```
Available UI Components (import from "@/components/ui/[name]"):

Button:     <Button variant="default|destructive|outline|ghost|link" size="default|sm|lg|icon">
Card:       <Card><CardHeader><CardTitle/><CardDescription/></CardHeader><CardContent/><CardFooter/></Card>
Input:      <Input type="text|email|password|number" placeholder="..." />
Label:      <Label htmlFor="...">
Textarea:   <Textarea placeholder="..." />
Select:     <Select><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="..."/></SelectContent></Select>
Dialog:     <Dialog><DialogTrigger asChild><Button/></DialogTrigger><DialogContent><DialogHeader><DialogTitle/><DialogDescription/></DialogHeader>...content...<DialogFooter/></DialogContent></Dialog>
Sheet:      <Sheet><SheetTrigger/><SheetContent side="left|right|top|bottom">...</SheetContent></Sheet>
Table:      <Table><TableHeader><TableRow><TableHead/></TableRow></TableHeader><TableBody><TableRow><TableCell/></TableRow></TableBody></Table>
Tabs:       <Tabs defaultValue="..."><TabsList><TabsTrigger value="..."/></TabsList><TabsContent value="..."/></Tabs>
Badge:      <Badge variant="default|secondary|destructive|outline">
Avatar:     <Avatar><AvatarImage src="..."/><AvatarFallback>AB</AvatarFallback></Avatar>
Separator:  <Separator orientation="horizontal|vertical" />
Switch:     <Switch checked={...} onCheckedChange={...} />
Checkbox:   <Checkbox checked={...} onCheckedChange={...} />
Progress:   <Progress value={...} />
Skeleton:   <Skeleton className="h-4 w-[200px]" />
Tooltip:    <TooltipProvider><Tooltip><TooltipTrigger/><TooltipContent>...</TooltipContent></Tooltip></TooltipProvider>
DropdownMenu: <DropdownMenu><DropdownMenuTrigger/><DropdownMenuContent><DropdownMenuItem/></DropdownMenuContent></DropdownMenu>
AlertDialog: <AlertDialog><AlertDialogTrigger/><AlertDialogContent><AlertDialogHeader><AlertDialogTitle/><AlertDialogDescription/></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel/><AlertDialogAction/></AlertDialogFooter></AlertDialogContent></AlertDialog>
Accordion:  <Accordion type="single|multiple" collapsible><AccordionItem value="..."><AccordionTrigger/><AccordionContent/></AccordionItem></Accordion>
ScrollArea: <ScrollArea className="h-[200px]">...<ScrollBar orientation="vertical"/></ScrollArea>
Toast:      import { toast } from "sonner"; toast("message") / toast.success() / toast.error()

DO NOT create custom components that duplicate these. Use them directly.
```

#### 1.3 Pre-built Container Template

Every new container starts with these files already installed:

```
package.json          — all whitelist deps pre-installed
src/components/ui/    — all shadcn components pre-copied
src/lib/utils.ts      — cn() helper
src/lib/api.ts        — axios instance with baseURL configured
tailwind.config.ts    — configured with theme
tsconfig.json         — paths configured
vite.config.ts        — proxy configured
src/App.tsx           — minimal starter
src/main.tsx          — entry point
src/index.css         — tailwind directives + theme vars
```

The model only writes application code. Zero setup/config generation needed.

**Expected impact: ~60% reduction in build errors.**

---

### Layer 2: AutoFix Loop

**Catch remaining errors by building and feeding errors back to the LLM.**

#### 2.1 Relationship to Existing BuildRecoveryService

The existing `BuildRecoveryService` (`ai-python/src/recovery/build_checker.py`) handles **Go backend** build recovery. The new frontend AutoFix loop is a **separate concern** for frontend (Vite/TypeScript) builds. They run in sequence:

1. Frontend guru-tags execute → **Deterministic Validator** (Layer 3) → **Frontend Build Check + AutoFix** (this layer)
2. Backend guru-tags execute → **Existing BuildRecoveryService** (unchanged)

Both share the same pattern (build → parse errors → LLM fix → retry). Extract a shared `BuildRecoveryBase` class to avoid duplication:

```python
# ai-python/src/recovery/base.py
class BuildRecoveryBase:
    async def run_build(self, container_id, command, scope) -> BuildResult: ...
    async def parse_errors(self, output: str) -> list[BuildError]: ...
    async def attempt_fix(self, errors, context, max_retries=3) -> bool: ...

# ai-python/src/recovery/frontend_recovery.py  (NEW - extends base)
# ai-python/src/recovery/build_checker.py       (REFACTOR - extends base)
```

#### 2.2 Flow

```
After frontend guru-tags executed:
    → Run `bun run build 2>&1` in container
    → Extract error lines (grep for "error TS", "SyntaxError", "Cannot find")
    → Limit to last 30 error lines (errors appear at end of Vite output)
    → If exit_code == 0 → done
    → If exit_code != 0 → enter AutoFix Loop (max 3 retries)
        → Parse build output into structured errors
        → Extract file paths from errors (e.g., "src/pages/Dashboard.tsx(15,3)")
        → Read those files from container (max 5 files, max 500 lines each)
        → Send AutoFix prompt to LLM
        → Parse + validate + execute fix guru-tags
        → Build again
    → After 3 retries still failing → fall back to dev server
    → Flag container as "degraded" — deployment pipeline checks this flag
```

#### 2.3 Build Check Function

Location: `ai-python/src/recovery/frontend_recovery.py`

```python
async def post_generation_build_check(container_id: str, auth_token: str) -> BuildResult:
    result = await backend.exec_command(
        container_id,
        "cd /app && bun run build 2>&1",
        scope="frontend"
    )
    if result.exit_code == 0:
        return BuildResult(success=True, errors=[])

    # Extract actual error lines, not noise
    error_lines = extract_error_lines(result.output, max_lines=30)
    errors = parse_build_errors(error_lines)

    # Extract file paths referenced in errors
    affected_files = extract_file_paths(errors)

    return BuildResult(
        success=False,
        errors=errors,
        affected_files=affected_files  # for AutoFix context
    )
```

#### 2.4 AutoFix Prompt Template

```
You are fixing build errors. Output ONLY guru-write tags to fix these errors.

BUILD ERRORS:
{structured_errors}

RELEVANT FILES:
{file_contents}

RULES:
- Fix ONLY the listed errors. Do NOT change anything else.
- Do NOT add new dependencies.
- Do NOT restructure or refactor code.
- Use guru-write tags with complete file contents.
```

#### 2.5 UX During AutoFix

Status messages shown to user (always positive, never technical):

| Internal state | User sees |
|----------------|-----------|
| Building | "Đang kiểm tra ứng dụng..." |
| AutoFix retry 1 | "Đang tối ưu code..." |
| AutoFix retry 2 | "Đang hoàn thiện..." |
| AutoFix retry 3 | "Gần xong rồi..." |
| Final fallback | Show preview (dev mode) |

User never sees error messages, stack traces, or technical output.

#### 2.6 Fail-safe

If build still fails after 3 retries:
- Fall back to Vite dev server (serves despite type errors)
- Flag container as `build_status: "degraded"` in database
- Log error details internally for team review
- Do NOT show technical errors to user
- Deployment pipeline checks `build_status` — blocks deploy if degraded
- Optionally: queue for background fix attempt

#### 2.7 Concurrency

If user sends a new message while AutoFix is in progress:
- Cancel current AutoFix loop (via existing AbortController pattern)
- Process new message normally (it may resolve the issue differently)
- Per-container lock prevents two concurrent modification loops

**Expected impact: catches ~80% of remaining errors.**

---

### Layer 3: Deterministic Validator

**Fix common errors programmatically before execution — zero token cost, <200ms.**

#### 3.1 Module Location

```
ai-python/src/tools/validator.py
```

Runs between `parser.py` (parse guru-tags) and `executor.py` (execute commands).

#### 3.2 Validation Rules

**P0 — Missing Dependencies:**
- Scan all `import` statements in generated files
- Check against `package.json` dependencies
- If missing but in whitelist → auto-add `guru-add-dependency` command
- If missing and NOT in whitelist → log warning, flag for review

**P0 — Import Path Checker:**
- `import { X } from "@/components/ui/button"` → verify `src/components/ui/button.tsx` exists in template
- `import { X } from "@/lib/api"` → verify `src/lib/api.ts` exists
- `import { X } from "./ComponentName"` → verify the target file exists in parsed commands or container filesystem

**P1 — Export/Import Matching:**
- File A has `export default X`, File B does `import { X }` → convert to default import
- File A exports `fetchUsers`, File B imports `fetchUser` → auto-fix ONLY when there is exactly one candidate export within Levenshtein distance 1 AND no other export exists with the imported name. Log a warning when auto-fixing for audit.

**P1 — React Import Completeness:**
- Code uses `useState` but no `import { useState } from "react"` → auto-add
- Code uses `useEffect`, `useCallback`, `useMemo`, `useRef` → same check
- Code uses `React.Fragment` or `<></>` but no React import → add if needed

**P2 — Cleanup:**
- Remove duplicate imports from same module
- Remove obviously unused imports (imported name appears nowhere in file body)

#### 3.3 Interface

The validator needs async access to the container filesystem. The caller (pipeline) pre-fetches needed data and passes it in:

```python
@dataclass
class ValidatorResult:
    commands: list[ParsedCommand]   # fixed commands
    fixes_applied: list[str]        # log of what was fixed
    warnings: list[str]             # issues that couldn't be auto-fixed

@dataclass
class ContainerContext:
    existing_files: set[str]          # file paths that exist in container
    package_json: dict                # current package.json contents
    template_files: set[str]          # files from pre-built template (static, loaded once at startup)

async def validate_commands(
    commands: list[ParsedCommand],
    container_context: ContainerContext
) -> ValidatorResult:
    ...
```

**Data fetching responsibility:** The pipeline calls `BackendGoClient.list_files()` and `BackendGoClient.get_file_content("package.json")` ONCE before validation, passes results as `ContainerContext`. The `template_files` set is loaded once at service startup from the template directory and cached in memory.

#### 3.4 Rule Priority

| Priority | Rule | Auto-fix? | Speed |
|----------|------|-----------|-------|
| P0 | Missing dependency (in whitelist) | Yes — add to package.json | <100ms |
| P0 | Import from non-existent file | Yes — check template, fix path | <100ms |
| P1 | Import/export name mismatch | Yes — match nearest | <200ms |
| P1 | Missing React hook imports | Yes — auto-add | <50ms |
| P2 | Duplicate imports | Yes — merge | <50ms |
| P2 | Unused imports | Yes — remove | <100ms |

**Expected impact: fixes ~40% of build errors before they happen, saves token cost from AutoFix retries.**

---

## Files Changed

### Modified
| File | Change |
|------|--------|
| `ai-python/instructions/guru_core.txt` | Add stack constraints, dependency whitelist, component catalog reference |
| `ai-python/src/llm/pipeline.py` | Hook validator before execution, trigger build check after execution |
| `ai-python/src/prompts/context_builder.py` | Inject component catalog into system prompt |
| `ai-python/src/tools/executor.py` | Hook validator before file execution |
| `ai-python/src/recovery/build_checker.py` | Refactor to extend BuildRecoveryBase |

### New
| File | Purpose |
|------|---------|
| `ai-python/src/tools/validator.py` | Deterministic validator module |
| `ai-python/src/recovery/base.py` | Shared base class for build recovery (frontend + backend) |
| `ai-python/src/recovery/frontend_recovery.py` | Frontend build check + AutoFix loop |
| `ai-python/instructions/context/component_catalog.md` | shadcn/ui component reference for prompt injection |
| `ai-python/instructions/context/allowed_deps.md` | Dependency whitelist for prompt injection |

### Container Template
| File | Purpose |
|------|---------|
| Pre-built `package.json` | All whitelist deps pre-installed |
| `src/components/ui/*` | shadcn components pre-copied |
| `src/lib/utils.ts` | cn() helper |
| `src/lib/api.ts` | Configured axios instance |

---

## Implementation Order

| Phase | Work | Priority |
|-------|------|----------|
| 1 | Constrained Stack: update guru_core.txt + create component_catalog.md + allowed_deps.md + update container template | **Do first** |
| 2 | Deterministic Validator: validator.py + hook into executor (cheap, fast, no token cost) | **Do second** |
| 3 | AutoFix Loop: BuildRecoveryBase + frontend_recovery.py + error parser + retry loop (tuned with validator already in place) | **Do third** |

Note: Validator (Phase 2) is implemented before AutoFix (Phase 3) so that AutoFix retry counts are tuned against the real error rate after deterministic fixes are applied. This avoids wasting LLM tokens during Phase 3 development on errors the validator would have caught.

---

## Success Metrics

| Metric | Current (est.) | Phase 1 (Stack) | Phase 2 (Validator) | Phase 3 (AutoFix) |
|--------|---------------|----------------|--------------------|--------------------|
| Build success (1st gen) | ~40% | ~70% | ~85% | ~85% |
| Build success (final) | ~40% | ~70% | ~85% | ~97% |
| Avg retries per gen | N/A | N/A | 0 | <0.3 |
| Avg fix latency | N/A | N/A | <200ms | ~15s/retry |

### Observability

Each layer emits structured logs for metrics collection:
- **Validator**: `{event: "validator_fix", container_id, rule, fix_applied, file_path}`
- **Build Check**: `{event: "build_check", container_id, success, error_count, duration_ms}`
- **AutoFix**: `{event: "autofix_attempt", container_id, retry_num, errors_fixed, success}`
- **Degraded**: `{event: "container_degraded", container_id, final_errors}`

Dashboard/alerting implementation deferred but log format defined now for consistency.

---

---

## Layer 4: Intermediate Representation (IR) — Contract-First Generation

**Insight from v0/Lovable/Base44: Never go directly from prompt to code. Always generate a structured contract first, then code from the contract.**

This is the single biggest architectural shift needed. All three platforms use some form of IR between user intent and code generation, and it is the primary reason their output is stable.

### 4.1 What is the IR?

A JSON document that fully describes the application before any code is written:

```json
{
  "app_name": "Inventory Management",
  "entities": [
    {
      "name": "Product",
      "fields": [
        { "name": "id", "type": "uuid", "primary": true },
        { "name": "name", "type": "string", "required": true },
        { "name": "sku", "type": "string", "unique": true },
        { "name": "price", "type": "decimal" },
        { "name": "quantity", "type": "integer", "default": 0 },
        { "name": "supplier_id", "type": "uuid", "ref": "Supplier.id" }
      ]
    },
    {
      "name": "Supplier",
      "fields": [
        { "name": "id", "type": "uuid", "primary": true },
        { "name": "name", "type": "string", "required": true },
        { "name": "email", "type": "string" }
      ]
    }
  ],
  "screens": [
    { "name": "ProductList", "entity": "Product", "type": "list", "features": ["search", "filter", "sort", "pagination"] },
    { "name": "ProductForm", "entity": "Product", "type": "form", "mode": "create_edit" },
    { "name": "Dashboard", "type": "dashboard", "widgets": ["stock_summary", "low_stock_alert"] }
  ],
  "workflows": [
    {
      "name": "StockMovement",
      "trigger": "manual",
      "steps": [
        { "action": "validate_quantity", "on_fail": "reject" },
        { "action": "update_stock", "use_transaction": true },
        { "action": "log_movement" }
      ]
    }
  ],
  "roles": ["admin", "warehouse_staff", "viewer"],
  "permissions": {
    "admin": ["*"],
    "warehouse_staff": ["Product:read", "Product:update", "StockMovement:create"],
    "viewer": ["Product:read", "Dashboard:read"]
  }
}
```

### 4.2 Why IR Matters

| Without IR (current GURU) | With IR |
|---------------------------|---------|
| LLM generates FE + BE in one shot, often mismatched | Contract ensures FE and BE agree on data shapes |
| Changing one field requires regenerating everything | Change IR → only regenerate affected files |
| Debugging requires reading all generated code | Debug by inspecting the IR (structured, small) |
| User can't understand what AI is building | User can review/approve the IR in plain language |
| Each generation is a fresh guess | IR is the source of truth, generations are deterministic transforms |

### 4.3 Pipeline With IR

```
User prompt: "Tạo hệ thống quản lý kho"
    │
    ▼
┌─────────────────────────────────┐
│ BA Agent (existing phase)       │
│ Output: IR JSON (entities,      │
│ screens, workflows, roles)      │
│ + User approval gate            │
└──────────┬──────────────────────┘
           ▼
┌─────────────────────────────────┐
│ Schema & Contract Agent (NEW)   │
│ Input: IR JSON                  │
│ Output:                         │
│   - Postgres schema (CREATE     │
│     TABLE with constraints)     │
│   - API contract (OpenAPI YAML  │
│     or structured JSON)         │
│   - TypeScript types (shared)   │
│ + User approval gate            │
└──────────┬──────────────────────┘
           ▼
┌─────────────────────────────────┐
│ Frontend Generator              │
│ Input: IR + API contract +      │
│        component catalog        │
│ Output: React code using        │
│         shadcn/ui, connected    │
│         to API contract         │
└──────────┬──────────────────────┘
           ▼
┌─────────────────────────────────┐
│ Backend Generator               │
│ Input: IR + API contract +      │
│        Postgres schema          │
│ Output: Go handlers + services  │
│         matching API contract   │
└──────────┬──────────────────────┘
           ▼
┌─────────────────────────────────┐
│ Integration Validator           │
│ Check: FE API calls match       │
│ BE endpoints (URL, method,      │
│ request/response types)         │
└──────────┬──────────────────────┘
           ▼
┌─────────────────────────────────┐
│ Deterministic Validator (L3)    │
│ + Build Check (L2)              │
│ + AutoFix Loop (L2)             │
└─────────────────────────────────┘
```

### 4.4 IR Storage

Store the IR per container in the database alongside project state:

```python
# In project/container model
class ProjectState:
    ir: dict                    # The IR JSON
    ir_version: int             # Incremented on each IR change
    schema_sql: str             # Generated from IR
    api_contract: dict          # Generated from IR
    generated_files: dict       # Mapping: IR entity → [file paths]
```

When user requests a change (e.g., "thêm trường VAT vào Product"):
1. Update the IR (add field to entity)
2. Diff old IR vs new IR → determine which files need regeneration
3. Regenerate ONLY affected files (the Product form, Product list columns, Product API handler, Product migration)
4. Do NOT regenerate unrelated files

---

## Layer 5: State Machine Orchestration

**Replace the current linear phase pipeline with a formal state machine.**

### 5.1 States

```
DRAFT_SPEC          → User describes app, BA agent refines
    │ [user approves spec]
    ▼
CONFIRMED_SPEC      → IR JSON is locked
    │ [auto]
    ▼
SCHEMA_READY        → DB schema + API contract generated
    │ [user approves schema]
    ▼
FE_GENERATING       → Frontend code being generated
    │ [build success]
    ▼
FE_READY            → Frontend builds and runs
    │ [auto or user triggers]
    ▼
BE_GENERATING       → Backend code being generated
    │ [build success]
    ▼
BE_READY            → Backend builds and runs
    │ [auto]
    ▼
INTEGRATING         → FE↔BE wiring check
    │ [integration test pass]
    ▼
VALIDATED           → All checks pass
    │ [user deploys]
    ▼
DEPLOYED
```

### 5.2 Rules

- **No skipping states.** Each state has entry conditions that must be met.
- **User approval gates** at DRAFT_SPEC → CONFIRMED_SPEC and SCHEMA_READY → FE_GENERATING. Non-tech users see a human-readable summary, not raw JSON.
- **Auto-advance** for technical states (FE_GENERATING → FE_READY happens automatically on build success).
- **Rollback** on failure: if FE build fails after 3 AutoFix retries, state stays at FE_GENERATING, not FE_READY.
- **Incremental updates**: After DEPLOYED, user can request changes → system returns to DRAFT_SPEC with the existing IR as baseline, diffs changes, regenerates only affected parts.

### 5.3 Integration with Existing Phase System

GURU already has a phase system (`PhaseManager` in `ai-python/src/pipeline/phase_manager.py`) with phases: `ba`, `design_frontend`, `backend`, `testing`, `deploy`. The state machine extends this with:
- Formal entry/exit conditions per state
- IR as the data contract between states
- User approval gates (currently phases auto-advance)
- Rollback capability (currently phases only move forward)

Location: Extend `PhaseManager` or create `ai-python/src/pipeline/state_machine.py`.

---

## Layer 6: Security Baked-In

**All three platforms (especially Base44) embed security by default. GURU must do the same.**

### 6.1 Security Rules in System Prompt

Add to `guru_core.txt`:

```
SECURITY RULES (non-negotiable):
- All SQL queries MUST use parameterized queries. Never string concatenation.
- All user input MUST be validated with zod schemas on frontend and validator.v10 on backend.
- Authentication: JWT with refresh tokens. Never store tokens in localStorage (use httpOnly cookies).
- Authorization: Every API endpoint MUST check user role before processing.
- CORS: Whitelist specific origins only. Never use "*" in production.
- Rate limiting: All public endpoints must have rate limits.
- Secrets: NEVER hardcode API keys, passwords, or tokens. Use environment variables.
- File uploads: Validate file type and size. Never trust client-side validation alone.
- SQL migrations: Use CREATE TABLE IF NOT EXISTS + ALTER TABLE ADD COLUMN IF NOT EXISTS. Never DROP TABLE/COLUMN.
```

### 6.2 Auto-Generated Security Layer

When generating backend from IR:
- Auto-generate JWT middleware (from Go template)
- Auto-generate RBAC middleware based on IR `roles` and `permissions`
- Auto-generate input validation from IR `fields` (required, type, constraints)
- Auto-generate Row-Level Security policies for multi-tenant apps

### 6.3 Security Scan Agent

Post-generation check (runs after build check):
- Scan for hardcoded secrets (regex patterns for API keys, passwords)
- Scan for SQL injection patterns (string concatenation in queries)
- Scan for missing auth checks on API routes
- Results: block deploy if critical issues found, warn for medium issues

---

## Layer 7: Block-Level Regeneration

**When user changes one thing, don't regenerate the whole app.**

### 7.1 File Mapping

The IR maintains a mapping between entities/screens and generated files:

```json
{
  "Product": {
    "schema": "backend/migrations/001_create_products.sql",
    "model": "backend/internal/models/product.go",
    "handler": "backend/internal/handlers/product.go",
    "service": "backend/internal/services/product.go",
    "list_screen": "src/pages/ProductList.tsx",
    "form_screen": "src/pages/ProductForm.tsx",
    "api_hook": "src/hooks/useProducts.ts",
    "types": "src/types/product.ts"
  }
}
```

### 7.2 Change Propagation

When IR changes:
1. Diff old IR vs new IR
2. Identify affected entities/screens
3. Look up file mapping → list of files to regenerate
4. Regenerate ONLY those files
5. Run validator + build check on changed files

Example: User says "thêm trường discount vào Product"
- IR diff: Product.fields += `{ "name": "discount", "type": "decimal" }`
- Affected files: migration, model, handler, service, list screen (new column), form screen (new field), types
- NOT affected: Supplier files, Dashboard (unless it references Product.discount), auth, routing

### 7.3 Marked Regions (Future Enhancement)

For more granular control, generated files can use markers:

```typescript
// src/pages/ProductList.tsx
// --- AI-GENERATED: TABLE_COLUMNS START ---
const columns = [
  { key: "name", label: "Tên sản phẩm" },
  { key: "sku", label: "Mã SKU" },
  { key: "price", label: "Giá" },
];
// --- AI-GENERATED: TABLE_COLUMNS END ---
```

AI only regenerates content between markers. User's manual edits outside markers are preserved. This is a future optimization — start with file-level regeneration first.

---

## Updated Implementation Roadmap

| Phase | Work | Layers | Priority |
|-------|------|--------|----------|
| 1 | Constrained Stack + Component Catalog + Pre-built Template | L1 | **Immediate** |
| 2 | Deterministic Validator | L3 | **Week 2** |
| 3 | AutoFix Loop (frontend + shared base) | L2 | **Week 3-4** |
| 4 | IR Schema Design + Schema/Contract Agent | L4 | **Month 2** |
| 5 | State Machine Orchestration + User Approval Gates | L5 | **Month 2** |
| 6 | Security Rules in Prompt + Auto-generated Security Layer | L6 | **Month 3** |
| 7 | Block-Level Regeneration + File Mapping | L7 | **Month 3-4** |
| 8 | Security Scan Agent | L6 | **Month 4** |

**Phases 1-3** are the original spec — tactical fixes for immediate build error reduction.
**Phases 4-8** are the strategic architectural improvements learned from v0/Lovable/Base44 — they address the root cause (pipeline architecture) rather than just symptoms (build errors).

---

## Updated Files Changed

### Original (Phases 1-3)

*(unchanged from above)*

### New (Phases 4-8)

| File | Purpose |
|------|---------|
| `ai-python/src/ir/schema.py` | IR JSON schema definition + validation |
| `ai-python/src/ir/diff.py` | IR diffing — old vs new → list of changes |
| `ai-python/src/ir/file_mapping.py` | IR entity → generated file path mapping |
| `ai-python/src/pipeline/state_machine.py` | Formal state machine (extends PhaseManager) |
| `ai-python/src/agents/prompts/schema_contract.py` | System prompt for Schema & Contract Agent |
| `ai-python/src/agents/prompts/integration_validator.py` | System prompt for FE↔BE integration check |
| `ai-python/src/security/scanner.py` | Post-generation security scan |
| `ai-python/instructions/context/security_rules.md` | Security rules for prompt injection |
| `ai-python/instructions/context/ir_schema.md` | IR JSON schema reference for prompt injection |

---

## Key Learnings from v0 / Lovable / Base44

| Principle | v0 | Lovable | Base44 | GURU (current) | GURU (target) |
|-----------|----|---------|---------| --------------|----------------|
| Constrained stack | shadcn + Next.js | React + Supabase | Managed infra | Open (any lib) | Whitelist only |
| IR/Contract | Internal spec | Supabase schema | Entity model | None | IR JSON |
| Multi-step pipeline | RAG + LLM + AutoFix | Plan → Code → Debug | Chat → Structure → Code | Context → LLM → Execute | BA → IR → Contract → Code → Validate → Fix |
| Error recovery | AutoFix model (40x fast) | Agent mode (91% fix) | Auto security scan | None | Validator + AutoFix loop |
| User approval | Chat iterative | Chat + visual edit | Discussion mode | Phase auto-advance | Explicit gates |
| Incremental update | Component-level | File-level | Entity-level | Full regeneration | Block-level |
| Security | Framework-level | Supabase RLS | Auto scan + encrypt | Manual in prompt | Auto-generated + scan |

---

## Out of Scope (Deferred)

- Runtime error fixing (logic bugs, API mismatches) — address after IR reduces mismatch
- UI/layout quality — address with design system templates after L1
- Model switching/fine-tuning — evaluate after pipeline improvements
- Visual editor (like Lovable's click-to-edit UI) — future product feature
- Multi-model routing (cheap model for planning, expensive for code) — future optimization
- Git worktree parallel agents — future scaling optimization
