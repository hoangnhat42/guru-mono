# Plan E1: File-Based Projects + Local Templates

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Docker-per-project with file-based project storage and local templates. Projects are created by copying templates to disk and served as static files.

**Architecture:** Templates stored in `backend/templates/`. Project creation copies template to `/data/projects/{id}/src/`. Build worker runs `bun install + next export` in background. Preview served as static files by Hono at `/preview/{id}/*`. All Docker-per-project code removed.

**Tech Stack:** Hono, Bun, Next.js (static export), Drizzle ORM, PostgreSQL

**Spec:** `docs/superpowers/specs/2026-03-29-phase-e1-file-based-projects-design.md`

---

## Task 1: Create Frontend Templates

Create the local template files that replace the git-cloned GitHub template.

**Files to create:**
- `backend/templates/frontend/base/package.json`
- `backend/templates/frontend/base/next.config.ts`
- `backend/templates/frontend/base/tsconfig.json`
- `backend/templates/frontend/base/postcss.config.mjs`
- `backend/templates/frontend/base/src/app/layout.tsx`
- `backend/templates/frontend/base/src/app/page.tsx`
- `backend/templates/frontend/base/src/app/globals.css`

---

## Task 2: DB Schema Migration — Add Project Phases + Build Status

Add new columns to projects table for phase tracking.

**Files:**
- Create new Drizzle migration
- Modify: `backend/src/db/schema/projects.ts`

---

## Task 3: File-Based Project Service (replace Docker file ops)

New service that reads/writes project files on disk instead of Docker exec.

**Files:**
- Create: `backend/src/modules/files/disk-files.service.ts`

---

## Task 4: Build Worker (background bun install + next export)

Background build process using child_process instead of Docker.

**Files:**
- Create: `backend/src/modules/projects/build-worker.ts`

---

## Task 5: Rewrite Project Routes (create → copy template → build)

Replace container-based project creation with file-based.

**Files:**
- Rewrite: `backend/src/modules/projects/projects.routes.ts`
- Rewrite: `backend/src/modules/projects/projects.service.ts`
- Modify: `backend/src/modules/projects/projects.schema.ts`

---

## Task 6: Static Preview Serving

Serve built project files at `/preview/{projectId}/*`.

**Files:**
- Modify: `backend/src/app.ts`
- Create: `backend/src/modules/projects/preview.routes.ts`

---

## Task 7: Rewire Generation Pipeline to Disk Files

Update generation service to read/write files on disk instead of Docker containers.

**Files:**
- Modify: `backend/src/modules/generation/generation.service.ts`
- Modify: `backend/src/modules/generation/context-builder.ts`
- Modify: `backend/src/modules/files/files.routes.ts`

---

## Task 8: Remove Docker-Per-Project Code

Clean up all Docker container management for user projects.

**Files to delete/modify:**
- Delete: `backend/src/modules/containers/container-pool.ts`
- Delete: `backend/src/modules/containers/container-monitor.ts`
- Simplify: `backend/src/modules/containers/containers.routes.ts`
- Simplify: `backend/src/modules/containers/containers.service.ts`
- Remove: `backend/src/Dockerfile` (the user project one)
- Modify: `backend/src/index.ts` (remove pool init)

---

## Task 9: Update Frontend for New API

Update frontend to use new project creation + preview flow.

**Files:**
- Modify: `frontend/src/lib/api/client.ts`
- Modify: `frontend/src/app/projects/components/ProjectPromptInterface.tsx`
- Modify: `frontend/src/app/projects/components/ProjectsGrid.tsx`
- Modify: `frontend/src/features/preview/components/LivePreview.tsx`

---

## Task 10: Integration Test + Push

Test the full flow: create project → build → preview → chat → AI modify → rebuild → preview updated.
