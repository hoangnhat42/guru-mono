# December v2 — Implementation Plan Overview

> **Spec:** `docs/superpowers/specs/2026-03-29-december-v2-production-refactor-design.md`

## Plan Structure

```
Plan A: Backend Foundation ← WRITTEN (12 tasks, ready to execute)
    ↓
Plan B: AI Quality Engine  ← Write after Plan A completes
Plan C: Frontend Refactor  ← Write after Plan A completes (parallel with B)
    ↓
Plan D: Production & Polish ← Write after B+C complete
```

---

## Plan A: Backend Foundation (READY)

**File:** `2026-03-29-plan-a-backend-foundation.md`
**Status:** Written, 12 tasks
**Phases:** 1 (Security) + 2 (Hono Migration) + 3 (PostgreSQL)

| Task | Description |
|------|-------------|
| 1 | Security — env vars, .env.example |
| 2 | Install Hono + deps, remove Express |
| 3 | Config (Zod env) + Logger (Pino) + Errors (AppError) |
| 4 | Middleware (request-id, logger, error-handler) |
| 5 | Database schema (7 tables) + Drizzle connection |
| 6 | Hono app factory + entry point |
| 7 | Containers module (migrate docker.ts) |
| 8 | Files module (migrate file.ts, export.ts, package.ts) |
| 9 | Generation module (migrate llm.ts + chat.ts) |
| 10 | Projects module (new — PostgreSQL CRUD) |
| 11 | Wire up + test all routes |
| 12 | Delete old Express code |

---

## Plan B: AI Quality Engine (NEXT)

**Phases:** 4 (Error Feedback) + 5 (Context Management) + 6 (File Op Transactions)

### Planned Tasks:

1. **Container error monitor** — `docker logs --follow` capture, parse build/runtime errors, store in error_logs table
2. **iframe error capture** — Inject postMessage script into Next.js template, frontend listener, forward to backend
3. **Auto-error-recovery pipeline** — Detect error → build recovery prompt → send to LLM → auto-fix → max 3 retries
4. **Hybrid context builder** — File tree (paths only) + active files + on-demand `<dec-read>` tool
5. **On-demand file reading** — System prompt instruction for `<dec-read>`, backend intercept and inject
6. **Server-side tag parser** — Parse `<dec-write/rename/delete>` on backend, not frontend
7. **File operation transactions** — Snapshot before batch → execute → rollback on failure
8. **Undo API** — `POST /api/v1/files/:projectId/undo` restore from snapshots
9. **Persist chat to PostgreSQL** — Replace in-memory Map with DB reads/writes
10. **Operation status API** — Return structured results to frontend

---

## Plan C: Frontend Refactor (PARALLEL WITH B)

**Phase:** 8 (Frontend)

### Planned Tasks:

1. **Install new deps** — zustand, @tanstack/react-virtual, react-resizable-panels, dompurify
2. **Feature folder structure** — Move components from app/ to features/
3. **Zustand stores** — chatStore, editorStore, previewStore, workspaceStore
4. **Streaming hook** — useStreamingChat with rAF buffer pattern
5. **WorkspaceLayout** — Resizable panels (chat + editor + preview)
6. **MessageList** — Virtualized with @tanstack/react-virtual
7. **CodeEditor** — Lazy-loaded Monaco via dynamic import
8. **LivePreview** — Sandboxed iframe + postMessage error listener
9. **ChatMessage** — Simplified (no file ops, just render status from server)
10. **Design tokens** — Tailwind @theme in globals.css
11. **Security** — DOMPurify for AI output, CSP headers
12. **API client update** — Point to new /api/v1/* routes

---

## Plan D: Production & Polish (FINAL)

**Phases:** 7 (Container Pool) + 9 (Prompt) + 10 (Infrastructure)

### Planned Tasks:

1. **Shared base image** — Build once, clone fast
2. **Container pool manager** — Pre-warm 3, background replenish
3. **System prompt rewrite** — Design system rules, component inventory, error prevention
4. **On-demand reading instructions** — Update prompt for `<dec-read>` usage
5. **Docker Compose** — postgres + backend + frontend + nginx
6. **Nginx config** — Reverse proxy, SSL-ready
7. **Graceful shutdown** — SIGTERM handler, drain connections
8. **Health check enhancement** — Docker pool status
9. **Backup strategy** — pg_dump cron, volume persistence

---

## Execution Order

```
Week 1:  Plan A (backend foundation)
Week 2:  Plan B (AI engine) + Plan C (frontend) in parallel
Week 3:  Plan D (production)
```
