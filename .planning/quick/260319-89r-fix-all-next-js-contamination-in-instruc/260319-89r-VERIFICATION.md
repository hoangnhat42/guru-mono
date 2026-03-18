---
phase: quick-260319-89r
verified: 2026-03-19T00:00:00Z
status: gaps_found
score: 9/11 must-haves verified
re_verification: false
gaps:
  - truth: "Frontend examples use axios via src/lib/api.ts (not raw fetch)"
    status: partial
    reason: "common_errors.md API and Data Fetching Errors section shows raw fetch() in both 'Wrong' AND 'Correct' examples. The 'Correct' examples at lines 241-254 and 260-268 still use raw fetch() instead of api.get(). This teaches the old pattern."
    artifacts:
      - path: "ai-python/instructions/context/common_errors.md"
        issue: "Lines 241-254 and 260-268 show 'Correct' examples using raw fetch() instead of api.get() from @/lib/api"
    missing:
      - "Replace the 'Correct' fetch() examples in the Network request failed and JSON parsing failed sections with api.get('/api/data') pattern"
  - truth: "VITE_API_BASE_URL (backend API URL) is used in src/lib/api.ts references and .env examples for the backend URL"
    status: partial
    reason: "VITE_API_BASE_URL appears in only one location: file_operations_examples.md line 449 inside a src/utils/api.ts helper example (which itself is a questionable pattern since it bypasses the axios instance). The vite_react_documentation.md positive check returned 0 occurrences. The plan required VITE_API_BASE_URL to appear in vite_react_documentation.md."
    artifacts:
      - path: "ai-python/instructions/context/vite_react_documentation.md"
        issue: "VITE_API_BASE_URL is absent from this file. The file consistently uses VITE_API_BASE (proxy prefix) with no mention of the distinct VITE_API_BASE_URL variable."
    missing:
      - "Add documentation of VITE_API_BASE_URL as the backend API base URL env var in vite_react_documentation.md, distinct from the VITE_API_BASE proxy prefix"
---

# Quick Task 260319-89r: Fix All Next.js Contamination in Instructions Verification Report

**Task Goal:** Fix all Next.js contamination in instructions + align with guru-react-template and guru-go-template repos
**Verified:** 2026-03-19
**Status:** gaps_found
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| #  | Truth | Status | Evidence |
|----|-------|--------|----------|
| 1  | No instruction file contains 'use client' directive | VERIFIED | `grep -rn "'use client'" ai-python/instructions/` returns zero results |
| 2  | No instruction file imports from next/image, next/link, or next/navigation | VERIFIED | Zero results across all instruction files |
| 3  | No instruction file references process.env.NEXT_PUBLIC_* or process.env.NODE_ENV | VERIFIED | Appears only in vite_react_documentation.md lines 11, 27-28, all in clearly-labeled "NEVER use" comparison sections — explicitly allowed by plan |
| 4  | All API route examples use /api/ prefix (not /api/v1/) | VERIFIED | Zero results for `/api/v1/` across all instruction files |
| 5  | All Go examples use pgx patterns (not GORM) | VERIFIED | Zero GORM/gorm/AutoMigrate results; pgx appears 12 times in database_examples.md, 5 in backend_api_examples.md, 5 in golang_api_examples.md |
| 6  | All Go response examples use gin.H direct format (not success:true wrapper) | VERIFIED | Zero results for `"success".*true` across all instruction files |
| 7  | Frontend examples use axios via src/lib/api.ts (not raw fetch) | PARTIAL | common_errors.md lines 241-254 and 260-268 show "Correct" examples with raw fetch() instead of api.get() |
| 8  | Router examples use createBrowserRouter + RouterProvider (not BrowserRouter + Routes) | VERIFIED | Zero BrowserRouter results; createBrowserRouter present in project_structure.md, vite_react_documentation.md, fullstack_saas_documentation.md, guru_core.txt, react_vite_examples.md |
| 9  | VITE_API_BASE (platform proxy prefix) is preserved where it documents the container proxy mechanism | VERIFIED | vite_react_documentation.md has 4 occurrences documenting the platform proxy; guru_core.txt preserved at line 90, 148 |
| 10 | VITE_API_BASE_URL (backend API URL) is used in src/lib/api.ts references and .env examples for the backend URL | PARTIAL | Only 1 occurrence total (file_operations_examples.md:449 in a utility helper). vite_react_documentation.md has 0 occurrences despite being the primary doc for this distinction. |
| 11 | package_information.md lists actually-installed packages only | VERIFIED | xlsx removed, next-themes removed; axios, react-error-boundary, @fontsource/geist, @fontsource/geist-mono, vaul, react-resizable-panels, input-otp all present |

**Score:** 9/11 truths verified

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `ai-python/instructions/examples/component_creation_examples.md` | Clean React component examples without Next.js | VERIFIED | No 'use client', no next/* imports |
| `ai-python/instructions/context/package_information.md` | Accurate package list matching guru-react-template | VERIFIED | Correct packages present, wrong packages removed |
| `ai-python/instructions/context/backend_api_documentation.md` | Correct /api/ routes and pgx-based response format | VERIFIED | /api/ routes present (5 occurrences), no success:true wrapper |
| `ai-python/instructions/guru_core.txt` | Core instructions with correct patterns | VERIFIED | pgx, createBrowserRouter, direct response format, /api/ prefix all confirmed |
| `ai-python/instructions/context/common_errors.md` | Error examples using correct patterns | PARTIAL | "Correct" code examples still use raw fetch() in API error section |
| `ai-python/instructions/context/vite_react_documentation.md` | VITE_API_BASE vs VITE_API_BASE_URL distinction documented | PARTIAL | VITE_API_BASE documented (4 mentions), VITE_API_BASE_URL absent from this file |

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `ai-python/instructions/context/vite_react_documentation.md` | `guru-react-template src/lib/api.ts` | axios import pattern | VERIFIED | `import api from '@/lib/api'` documented at line 90, axios pattern explained |
| `ai-python/instructions/context/backend_api_documentation.md` | `guru-go-template main.go` | route prefix and response format | VERIFIED | `/api/` prefix present (5 occurrences), direct gin.H format |

### Requirements Coverage

| Requirement | Description | Status | Evidence |
|-------------|-------------|--------|----------|
| QUICK-89r | Fix Next.js contamination and align with template repos | PARTIAL | 9/11 truths verified; 2 partial items remain |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `ai-python/instructions/context/common_errors.md` | 241-254 | "Correct" example uses raw `fetch()` for network error handling | Warning | AI may learn to use raw fetch() in error-handling code, bypassing the axios instance |
| `ai-python/instructions/context/common_errors.md` | 260-268 | "Correct" example uses raw `fetch()` for JSON parsing | Warning | Same as above — inconsistent with the "always use api.get()" mandate in guru_core.txt |

### Human Verification Required

None — all items were verifiable programmatically.

### Gaps Summary

Two partial items remain:

**Gap 1 — common_errors.md raw fetch in "Correct" examples**

The `common_errors.md` "API and Data Fetching Errors" section was supposed to show correct patterns. The "Wrong" example (lines 235-238) correctly shows bad fetch() usage. However, the "Correct" examples at lines 241-254 and 260-268 still use raw `fetch()` for error handling demonstrations, instead of `api.get()` from `@/lib/api`. The plan says "Exception: SSE streaming can keep raw fetch" — these are not SSE calls. This inconsistency means the error docs contradict the main pattern documentation.

**Gap 2 — VITE_API_BASE_URL undocumented in vite_react_documentation.md**

The plan explicitly states VITE_API_BASE_URL should be documented as the backend API URL variable, distinct from the VITE_API_BASE proxy prefix. The vite_react_documentation.md positive check (`grep -c "VITE_API_BASE_URL"`) returned 0. The only occurrence in the codebase is a single utility helper in file_operations_examples.md. This means the documentation for the two-variable distinction is incomplete — readers of the primary Vite React doc cannot learn when to use VITE_API_BASE_URL vs VITE_API_BASE.

These are both correctness gaps rather than blockers — the core Next.js contamination removal (the primary goal) is complete.

---

_Verified: 2026-03-19_
_Verifier: Claude (gsd-verifier)_
