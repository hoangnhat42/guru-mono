---
phase: quick
plan: 260319-cse
subsystem: backend-go/templates
tags: [templates, performance, git-clone-removal]
dependency_graph:
  requires: []
  provides: [embedded-templates, cp-based-provisioning]
  affects: [project-creation, docker-build]
tech_stack:
  added: []
  patterns: [copyTemplate-recursive-copy, placeholder-replacement]
key_files:
  created:
    - backend-go/templates/react/ (70+ files - full React template)
    - backend-go/templates/go/ (7 files - Go backend template)
    - backend-go/templates/react/.env.local.template
    - backend-go/.gitignore
  modified:
    - backend-go/internal/services/process.go
    - backend-go/Dockerfile
decisions:
  - Renamed copyDir to copyTemplate to avoid conflict with existing copyDir in export.go
  - Used pure-Go recursive copy instead of exec cp for cross-platform safety
  - Kept fallback .env.local generation if .env.local.template is missing
metrics:
  duration: 3min
  completed: "2026-03-19T02:19:04Z"
  tasks: 2
  files: 77
---

# Quick Task 260319-cse: Embed FE/BE Template Repos into Source Summary

Embedded guru-react-template and guru-go-template directly into backend-go/templates/, replacing all git clone calls with local copyTemplate operations for network-independent, faster project creation.

## Task Results

| # | Task | Commit | Status |
|---|------|--------|--------|
| 1 | Copy template repos into backend-go/templates/ and pre-configure | e3924c8 | Done |
| 2 | Replace git clone with cp in process.go and update Dockerfile | 9129a71 | Done |

## What Changed

### Task 1: Embed Templates
- Copied guru-react-template (70+ files) into `backend-go/templates/react/`, excluding `.git`, `node_modules`, `pnpm-lock.yaml`, `README.md`, `.dockerignore`, `Dockerfile`, `nginx.conf`
- Copied guru-go-template (7 files: `.air.toml`, `.env.example`, `.gitignore`, `go.mod`, `go.sum`, `main.go`, `migrate.go`) into `backend-go/templates/go/`
- Pre-configured `vite.config.ts` with `__GURU_CONTAINER_ID__` placeholder for base path and dev server config
- Added `.env.local.template` with placeholder for VITE_API_BASE
- Created `backend-go/.gitignore` to exclude `templates/react/node_modules/`

### Task 2: Replace git clone with local copy
- Removed `FrontendTemplateURL` and `GolangTemplateURL` constants
- Added `ReactTemplateDir` and `GoTemplateDir` constants (`/app/templates/react`, `/app/templates/go`)
- Added `copyTemplate()` - pure-Go recursive directory copy (skips .git, preserves file permissions)
- Added `copyMissingFiles()` - no-clobber copy for template files that don't exist in destination
- Added `copyGolangTemplate()` - replaces `cloneGolangTemplate()` with local copy + no-clobber logic
- Replaced `CreateProcess` git clone with `copyTemplate` + `__GURU_CONTAINER_ID__` placeholder replacement
- Removed BrowserRouter basename patching code (template is pre-configured)
- Removed createBrowserRouter warning code
- Added `COPY templates ./templates` to Dockerfile for Docker image inclusion

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Renamed copyDir to copyTemplate to avoid redeclaration**
- **Found during:** Task 2
- **Issue:** `copyDir` function already existed in `export.go` within the same package
- **Fix:** Renamed the new function to `copyTemplate` to avoid Go compilation error
- **Files modified:** backend-go/internal/services/process.go

## Verification

- Zero `git clone` calls in process.go (grep returns 0)
- Zero references to `FrontendTemplateURL` or `GolangTemplateURL`
- `__GURU_CONTAINER_ID__` placeholder present in template vite.config.ts
- `go build ./...` succeeds with no errors
- Both `backend-go/templates/react/package.json` and `backend-go/templates/go/main.go` exist
- `COPY templates` directive present in Dockerfile
