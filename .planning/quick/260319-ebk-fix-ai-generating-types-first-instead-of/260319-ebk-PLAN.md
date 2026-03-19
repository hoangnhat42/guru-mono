---
phase: quick
plan: 260319-ebk
type: execute
wave: 1
depends_on: []
files_modified:
  - ai-python/instructions/guru_core.txt
  - ai-python/instructions/examples/fullstack_saas_examples.md
  - ai-python/instructions/examples/react_vite_examples.md
  - backend-go/internal/routes/containers.go
  - backend-go/go.mod
  - backend-go/go.sum
autonomous: true
requirements: []
must_haves:
  truths:
    - "AI generates App.tsx or page components with inline types as its FIRST file, not types/index.ts"
    - "SaaS generation flow lists pages before separate type files"
    - "Excel files uploaded to knowledge base are parsed into structured text, not stored as binary placeholder"
  artifacts:
    - path: "ai-python/instructions/guru_core.txt"
      provides: "Reordered SaaS generation flow — pages first, types inline or last"
      contains: "App.tsx"
    - path: "ai-python/instructions/examples/fullstack_saas_examples.md"
      provides: "Updated generation checklist — pages before types"
    - path: "ai-python/instructions/examples/react_vite_examples.md"
      provides: "Example 5 rewritten to inline types in App.tsx"
    - path: "backend-go/internal/routes/containers.go"
      provides: "Excel parsing via excelize library"
      contains: "excelize"
  key_links:
    - from: "ai-python/instructions/guru_core.txt"
      to: "AI LLM behavior"
      via: "instruction loading"
      pattern: "SaaS Generation Flow"
    - from: "backend-go/internal/routes/containers.go"
      to: "excelize"
      via: "import and function call"
      pattern: "OpenReader|excelize"
---

<objective>
Fix two independent issues: (1) Reorder AI instruction files so the AI generates beautiful working UI pages first (with inline types), not separate types/index.ts as the first file. (2) Add Excel file parsing to the Go backend document upload handler so .xlsx/.xls files are extracted as structured text for AI context.

Purpose: Issue 1 improves first-response quality — users see a working app immediately instead of TypeScript interfaces. Issue 2 enables knowledge base to understand Excel data.
Output: Updated instruction files + updated containers.go with excelize integration.
</objective>

<execution_context>
@/Users/nhn/.claude/get-shit-done/workflows/execute-plan.md
@/Users/nhn/.claude/get-shit-done/templates/summary.md
</execution_context>

<context>
@ai-python/instructions/guru_core.txt
@ai-python/instructions/examples/fullstack_saas_examples.md
@ai-python/instructions/examples/react_vite_examples.md
@backend-go/internal/routes/containers.go
@backend-go/go.mod
</context>

<tasks>

<task type="auto">
  <name>Task 1: Reorder AI instructions — pages first, inline types, no separate types/index.ts</name>
  <files>ai-python/instructions/guru_core.txt, ai-python/instructions/examples/fullstack_saas_examples.md, ai-python/instructions/examples/react_vite_examples.md</files>
  <action>
Three files need changes to eliminate "types/index.ts first" pattern:

**guru_core.txt (lines 776-785) — SaaS Generation Flow Step 2:**
Replace the current file order:
```
1. src/types/index.ts
2. src/lib/mock-data.ts (optional)
3. src/components/layout/
4. src/pages/Dashboard.tsx
...
```
With this order (pages first, types inline):
```
1. src/components/layout/ — Sidebar + Header layout with navigation
2. src/pages/Dashboard.tsx — stats cards + charts + recent items, ALL with mock data and inline types
3. src/pages/{Entity}List.tsx — DataTable with search, pagination, actions — inline types, mock data in same file
4. src/pages/{Entity}Form.tsx — Create/Edit forms with validation
5. src/router.tsx — createBrowserRouter with all routes
6. src/App.tsx — RouterProvider
7. src/main.tsx — entry point
8. src/types/index.ts (OPTIONAL, only if >3 entities share types) — extract shared interfaces
```
Add a note: "IMPORTANT: Define TypeScript interfaces inline at the top of each page file. Do NOT generate a separate types/index.ts as the first file — the user should see a beautiful working page as the AI's first output, not type definitions."

Remove `src/lib/mock-data.ts` as a separate step — mock data should be inline in each page file (simpler, fewer files, immediate visual result).

**fullstack_saas_examples.md (lines 160-169) — Generation Checklist:**
Update "Frontend Generation Order" to match the new order from guru_core.txt. Remove `types/index.ts` as step 1. Put page components first. Add note that types should be inline in page files.

Also update the mock data section (lines 27-51): Change "Mock data pattern (src/lib/mock-data.ts)" to show mock data inline in the Dashboard component instead of a separate file. Keep the same realistic data but show it defined at the top of Dashboard.tsx with inline interfaces.

**react_vite_examples.md — Example 5 (lines 404-576):**
This example generates `src/types/index.ts` as a separate guru-write BEFORE App.tsx. Fix by:
- Remove the separate `<guru-write file_path="src/types/index.ts">` block
- Move the `Project` and `DashboardStats` interfaces inline at the top of App.tsx (before the component, after imports)
- Remove the `import type { Project } from '@/types'` line since the type is now local
- Keep everything else the same (the example is otherwise good)
  </action>
  <verify>
    <automated>grep -n "types/index.ts" ai-python/instructions/guru_core.txt ai-python/instructions/examples/fullstack_saas_examples.md ai-python/instructions/examples/react_vite_examples.md | grep -v "OPTIONAL\|optional\|only if\|extract shared" | head -20; echo "---"; grep -n "Step 2" ai-python/instructions/guru_core.txt | head -5</automated>
  </verify>
  <done>All three instruction files list page components (Dashboard, List pages) before any separate types file. types/index.ts is marked as optional/last. Example 5 in react_vite_examples.md has inline types in App.tsx. No instruction tells the AI to generate types/index.ts as the FIRST file.</done>
</task>

<task type="auto">
  <name>Task 2: Add Excel file parsing to Go backend document upload</name>
  <files>backend-go/internal/routes/containers.go, backend-go/go.mod, backend-go/go.sum</files>
  <action>
Add excelize library support to parse .xlsx files in handleUploadDocument:

1. Run `cd backend-go && go get github.com/xuri/excelize/v2` to add the dependency.

2. In containers.go, add import: `"github.com/xuri/excelize/v2"`

3. In handleUploadDocument, BEFORE the `isTextFile` check block (around line 856), add Excel detection and parsing:

```go
// Check for Excel files
isExcelFile := strings.HasSuffix(strings.ToLower(header.Filename), ".xlsx") ||
    strings.HasSuffix(strings.ToLower(header.Filename), ".xls")

if isExcelFile {
    f, err := excelize.OpenReader(bytes.NewReader(content))
    if err == nil {
        defer f.Close()
        var sb strings.Builder
        for _, sheetName := range f.GetSheetNames() {
            sb.WriteString(fmt.Sprintf("=== Sheet: %s ===\n", sheetName))
            rows, err := f.GetRows(sheetName)
            if err != nil {
                sb.WriteString(fmt.Sprintf("[Error reading sheet: %v]\n", err))
                continue
            }
            for i, row := range rows {
                if i == 0 {
                    // Header row
                    sb.WriteString("| " + strings.Join(row, " | ") + " |\n")
                    sb.WriteString("|" + strings.Repeat(" --- |", len(row)) + "\n")
                } else {
                    // Pad row to match header length if needed
                    for len(row) < len(rows[0]) {
                        row = append(row, "")
                    }
                    sb.WriteString("| " + strings.Join(row, " | ") + " |\n")
                }
            }
            sb.WriteString("\n")
        }
        contentText = sb.String()
    } else {
        contentText = fmt.Sprintf("[Failed to parse Excel file: %s (%v)]", header.Filename, err)
    }
} else if isTextFile {
```

This replaces the simple `if isTextFile {` with `if isExcelFile { ... } else if isTextFile {` — the else branch and binary fallback remain unchanged.

4. Add `"bytes"` to the import block if not already present (it likely is, but verify).

5. Run `cd backend-go && go build ./...` to verify compilation.
  </action>
  <verify>
    <automated>cd /Users/nhn/Desktop/Work/guru/guru-next-fe/backend-go && go build ./... 2>&1</automated>
  </verify>
  <done>Excel files (.xlsx, .xls) uploaded to knowledge base are parsed into markdown table format with sheet names, column headers, and row data. The structured text is stored in content_text for AI context. `go build ./...` compiles successfully.</done>
</task>

</tasks>

<verification>
- grep instruction files to confirm types/index.ts is NOT listed as step 1 anywhere
- `cd backend-go && go build ./...` compiles without errors
- grep containers.go for "excelize" to confirm integration
</verification>

<success_criteria>
1. AI instructions consistently show page components generated first, with types inline — no "types/index.ts" as the first generated file
2. Excel files are parsed into structured markdown tables preserving sheet names, headers, and data rows
3. Go backend compiles cleanly with the new excelize dependency
</success_criteria>

<output>
After completion, create `.planning/quick/260319-ebk-fix-ai-generating-types-first-instead-of/260319-ebk-SUMMARY.md`
</output>
