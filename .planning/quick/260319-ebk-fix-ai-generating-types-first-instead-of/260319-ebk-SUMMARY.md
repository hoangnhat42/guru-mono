---
phase: quick
plan: 260319-ebk
subsystem: ai-instructions, backend-go
tags: [ai-instructions, excel-parsing, frontend-first, knowledge-base]
dependency_graph:
  requires: []
  provides: [inline-types-instruction-pattern, excel-document-parsing]
  affects: [ai-python/instructions, backend-go/containers]
tech_stack:
  added: [excelize/v2]
  patterns: [inline-types-in-pages, markdown-table-excel-output]
key_files:
  created: []
  modified:
    - ai-python/instructions/guru_core.txt
    - ai-python/instructions/examples/fullstack_saas_examples.md
    - ai-python/instructions/examples/react_vite_examples.md
    - backend-go/internal/routes/containers.go
    - backend-go/go.mod
    - backend-go/go.sum
decisions:
  - "GetSheetList() used instead of GetSheetNames() for excelize v2.10.1 API compatibility"
metrics:
  duration: 3min
  completed: "2026-03-19T03:23:38Z"
  tasks_completed: 2
  tasks_total: 2
---

# Quick Task 260319-ebk: Fix AI Generating Types First + Excel Parsing Summary

Reordered AI instruction files so pages generate first with inline types (not separate types/index.ts), and added Excel file parsing to Go backend document upload handler using excelize library.

## Task Results

### Task 1: Reorder AI instructions -- pages first, inline types, no separate types/index.ts
- **Commit:** 8519207
- **Changes:**
  - guru_core.txt: Reordered SaaS Generation Flow Step 2 -- layout and pages first, types/index.ts last and optional
  - Added explicit instruction: "Do NOT generate a separate types/index.ts as the first file"
  - fullstack_saas_examples.md: Updated mock data example to show inline pattern in Dashboard.tsx instead of separate file
  - fullstack_saas_examples.md: Updated Frontend Generation Order checklist -- pages before types
  - react_vite_examples.md: Removed separate guru-write for types/index.ts in Example 5, inlined Project/DashboardStats interfaces in App.tsx

### Task 2: Add Excel file parsing to Go backend document upload
- **Commit:** d3790d3
- **Changes:**
  - Added excelize/v2 dependency to backend-go
  - Added Excel detection (.xlsx/.xls) before the isTextFile check in handleUploadDocument
  - Parses all sheets into markdown table format with sheet names, column headers, and data rows
  - Pads short rows to match header length
  - Falls back to error message if parsing fails
  - Fixed API call: GetSheetList() instead of GetSheetNames() for excelize v2.10.1

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed excelize API method name**
- **Found during:** Task 2
- **Issue:** Plan specified `f.GetSheetNames()` but excelize v2.10.1 uses `f.GetSheetList()`
- **Fix:** Changed to `f.GetSheetList()` based on source inspection
- **Files modified:** backend-go/internal/routes/containers.go
- **Commit:** d3790d3

**2. [Rule 3 - Blocking] Fixed go.sum missing entries after dependency upgrade**
- **Found during:** Task 2
- **Issue:** `go get excelize` upgraded Go minimum version and several transitive deps, causing missing go.sum entries
- **Fix:** Ran `go mod tidy` to resolve all dependency checksums
- **Files modified:** backend-go/go.mod, backend-go/go.sum
- **Commit:** d3790d3

## Verification

- All three instruction files list page components before any separate types file
- types/index.ts is marked as optional/last in all generation orders
- Example 5 has inline types in App.tsx with no separate types/index.ts guru-write block
- `go build ./...` compiles successfully with excelize integration
- grep confirms "excelize" import and usage in containers.go
