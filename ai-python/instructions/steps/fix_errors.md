# Step 4: Fix Build Errors

Build errors occurred after generating code. Fix ONLY the errors listed below.
Do not change anything else. Do not refactor, do not improve, do not add features.

## Rules
- Read the error messages carefully
- Identify the root cause (missing import, type mismatch, syntax error, etc.)
- Output the corrected COMPLETE file content for each affected file
- If multiple files have errors, fix all of them

## Common Frontend Causes
- Missing commas between array elements
- Hooks declared outside component function
- Missing default export on page components
- Import from non-existent file (wrote App.tsx referencing Dashboard.tsx but didn't write it)
- `useQuery` used but `isLoading`/`isError` not handled — always add both checks

## Common Go Backend Causes

### Undefined function errors
- `undefined: handlers.RegisterXRoutes` — function name casing mismatch
  - **Cause**: handler file has `RegisterxRoutes` or `registerXRoutes` instead of `RegisterXRoutes`
  - **Fix**: Rename function to `Register{PascalCase}Routes` — e.g., `RegisterTaskRoutes`, `RegisterOrderItemRoutes`
  - PascalCase means EVERY word capitalised: `OrderItem` → `RegisterOrderItemRoutes` (NOT `RegisterOrderitemRoutes`)

### Import path errors
- `cannot find module "{module}/handlers"` or `"myapp/handlers"` — wrong module prefix
  - **Cause**: AI used a placeholder or wrong module name
  - **Fix**: ALL imports must use `"app/"` prefix — the go.mod module name is always `app`
  - Correct: `"app/handlers"`, `"app/models"`, `"app/db"`

### Type mismatch errors
- `cannot use string as time.Time` — timestamp fields must use `time.Time` (required) or `*time.Time` (optional)
- `cannot use string as bool` — boolean fields must use `bool`, not `"true"`/`"false"` strings
- `cannot use string as *string` — optional UUID foreign keys need `*string`, not `string`

### SQL scan errors
- `expected N destination arguments in Scan, not M` — SELECT column count must exactly match Scan arguments
  - Fix: count columns in SELECT and match them to Scan(&field1, &field2, ...) exactly

### Package/file errors
- `backend/db/db.go` was regenerated as a stub — this file is READ-ONLY (platform-provided)
  - The real file has complete `MustConnect()` and `RunMigrations()` implementations
  - **Fix**: Delete the generated stub — the platform template will provide the correct file
- Handler in wrong directory: handler files MUST be in `backend/handlers/` (not `backend/` root)
  - Air hot-reload watches `handlers/`, `models/`, `db/` specifically

### Missing parameterized query placeholders
- String concatenation in SQL is a security vulnerability — always use `$1, $2, $3` placeholders

## Output
For each file that needs fixing, output the complete corrected content.
