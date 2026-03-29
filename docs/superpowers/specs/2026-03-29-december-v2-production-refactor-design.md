# December v2 — Production Refactor Design Spec

## Goal

Refactor December from a local prototype into a production-ready AI web app builder. Priority #1: AI generates excellent frontend code. The platform should be deployable on Linux/Ubuntu with persistent data, robust error handling, and competitive architecture.

## Current State

December is a full-stack AI development platform that generates/manages containerized Next.js apps. Current stack: Next.js 15 frontend + Express 5 backend + Bun runtime + Docker containers. No database (in-memory), no error feedback loop, no persistence, hardcoded secrets, client-side file operations via regex parsing.

## Target State

A production-grade platform where:
1. AI generates high-quality code and auto-fixes errors (error feedback loop)
2. All data persists across restarts/deploys (PostgreSQL)
3. File operations are atomic with undo capability (server-side transactions)
4. Context management is intelligent (hybrid: tree + active files + on-demand)
5. Container creation is instant (pre-warm pool)
6. Codebase is maintainable, type-safe, and testable

---

## Tech Stack

| Layer | Current | Target |
|-------|---------|--------|
| Frontend framework | Next.js 15 + React 19 | Same (no change) |
| Frontend state | useState scattered | Zustand (4 stores) |
| Frontend streaming | Manual SSE parse | rAF-buffered SSE |
| Frontend lists | Full render | @tanstack/react-virtual |
| Frontend panels | Fixed layout | react-resizable-panels |
| Frontend security | None | DOMPurify + CSP |
| Backend framework | Express 5 | Hono (Bun-native) |
| Backend runtime | Bun | Same (no change) |
| Database | In-memory Map | PostgreSQL 16 + Drizzle ORM |
| Validation | None | Zod (request + env) |
| Logging | console.log | Pino (structured JSON) |
| Error handling | try-catch x12 | Global middleware + AppError |
| AI integration | OpenAI SDK (TS) | Same, within Hono backend |
| File operations | Client-side regex | Server-side parsing + transactions |
| Container mgmt | Build per project | Pre-warm pool + resource limits |
| Deploy | Manual start.sh | Docker Compose + Nginx |

---

## Architecture Overview

```
                    ┌─────────────────┐
                    │     Nginx       │
                    │  (reverse proxy)│
                    └────────┬────────┘
                             │
              ┌──────────────┼──────────────┐
              │                             │
     ┌────────▼────────┐          ┌─────────▼─────────┐
     │   Next.js 15    │          │   Hono Backend     │
     │   Frontend      │◄────────►│   (Bun runtime)    │
     │                 │   REST   │                     │
     │  Zustand stores │   + SSE  │  Modules:           │
     │  - chat         │          │  - generation       │
     │  - editor       │          │  - projects         │
     │  - preview      │          │  - containers       │
     │  - workspace    │          │  - files            │
     │                 │          │                     │
     └─────────────────┘          └──────────┬──────────┘
                                             │
                              ┌──────────────┼──────────────┐
                              │              │              │
                    ┌─────────▼──┐   ┌───────▼───┐   ┌─────▼──────┐
                    │ PostgreSQL │   │  Docker   │   │  OpenAI    │
                    │ 16 + pgvec│   │  Engine   │   │  API       │
                    │            │   │           │   │ (OpenRouter)│
                    │ - projects │   │ Container │   │            │
                    │ - sessions │   │ Pool      │   │ Streaming  │
                    │ - messages │   │ (3 warm)  │   │ Responses  │
                    │ - snapshots│   │           │   │            │
                    │ - errors   │   │ User      │   └────────────┘
                    │ - file_ops │   │ Projects  │
                    └────────────┘   └───────────┘
```

---

## Phase 1: Security Fixes (Prerequisite)

### 1.1 Remove Hardcoded API Key
- Move `config.ts` API key to environment variables
- Create `.env.example` template
- Validate env with Zod on startup — crash immediately if missing

### 1.2 CORS Hardening
- Replace `Access-Control-Allow-Origin: *` with whitelist: `[FRONTEND_URL]`
- Add `secureHeaders()` (Hono built-in, equivalent to Helmet)
- Add CSRF protection via `hono/csrf`

---

## Phase 2: Backend Migration (Express → Hono)

### 2.1 Project Structure (Feature-Sliced Modules)

```
backend/
├── src/
│   ├── index.ts                    # Entry: app.listen()
│   ├── app.ts                      # Hono app factory (testable)
│   ├── config/
│   │   └── env.ts                  # Zod-validated env schema
│   ├── middleware/
│   │   ├── error-handler.ts        # Global: AppError + ZodError + fallback
│   │   ├── logger.ts               # Pino request logging
│   │   ├── rate-limit.ts           # 100/min general, 10/min LLM
│   │   └── request-id.ts           # UUID per request for tracing
│   ├── modules/
│   │   ├── projects/
│   │   │   ├── projects.routes.ts
│   │   │   ├── projects.service.ts
│   │   │   └── projects.schema.ts  # Zod request/response schemas
│   │   ├── generation/
│   │   │   ├── generation.routes.ts
│   │   │   ├── generation.service.ts
│   │   │   ├── generation.stream.ts  # SSE via streamSSE()
│   │   │   ├── context-builder.ts    # Hybrid context assembly
│   │   │   ├── tag-parser.ts         # Server-side dec-* tag parsing
│   │   │   └── error-recovery.ts     # Auto-fix pipeline
│   │   ├── containers/
│   │   │   ├── containers.routes.ts
│   │   │   ├── containers.service.ts
│   │   │   ├── container-pool.ts     # Pre-warm pool management
│   │   │   ├── container-monitor.ts  # Build/runtime error capture
│   │   │   └── docker-client.ts      # Dockerode wrapper
│   │   └── files/
│   │       ├── files.routes.ts
│   │       ├── files.service.ts
│   │       ├── snapshot.service.ts   # Snapshot before AI changes
│   │       └── transaction.ts        # Atomic multi-file operations
│   ├── db/
│   │   ├── index.ts                  # Drizzle + postgres.js pool
│   │   ├── migrate.ts               # Run migrations on startup
│   │   └── schema/
│   │       ├── projects.ts
│   │       ├── sessions.ts
│   │       ├── messages.ts
│   │       ├── attachments.ts
│   │       ├── file-snapshots.ts
│   │       ├── file-operations.ts
│   │       ├── error-logs.ts
│   │       └── index.ts             # Re-exports all schemas
│   └── lib/
│       ├── errors.ts                 # AppError class hierarchy
│       └── logger.ts                 # Pino config
├── drizzle.config.ts
└── package.json
```

### 2.2 App Factory Pattern

```typescript
// app.ts — exported for testing without starting server
export function createApp() {
  const app = new Hono();
  app.use("*", requestId());
  app.use("*", loggerMiddleware());
  app.use("*", secureHeaders());
  app.use("*", cors({ origin: [env.FRONTEND_URL] }));
  app.onError(errorHandler);

  app.route("/api/v1/projects", projectsRoutes);
  app.route("/api/v1/generate", generationRoutes);
  app.route("/api/v1/containers", containerRoutes);
  app.route("/api/v1/files", filesRoutes);
  app.get("/health", healthCheck);

  return app;
}
```

### 2.3 API Routes

```
POST   /api/v1/projects                       # Create project
GET    /api/v1/projects                        # List projects
GET    /api/v1/projects/:id                    # Get project
DELETE /api/v1/projects/:id                    # Delete project

POST   /api/v1/generate/:projectId             # Chat + code gen (SSE)
GET    /api/v1/generate/:projectId/history      # Chat history

GET    /api/v1/files/:projectId/tree            # File tree (paths only)
GET    /api/v1/files/:projectId/content         # Read file content
PUT    /api/v1/files/:projectId                 # Write file
PUT    /api/v1/files/:projectId/rename          # Rename file
DELETE /api/v1/files/:projectId                 # Delete file
POST   /api/v1/files/:projectId/undo            # Undo last AI batch

GET    /api/v1/containers/:id/status            # Container status
POST   /api/v1/containers/:id/start             # Start container
POST   /api/v1/containers/:id/stop              # Stop container
POST   /api/v1/containers/:id/dependencies      # Add npm package
GET    /api/v1/containers/:id/export            # Export as ZIP
GET    /api/v1/containers/:id/errors            # Recent errors

GET    /health                                  # DB + Docker health
```

Response format:
- Success: `{ data: T }`
- Error: `{ error: { code: string, message: string, details?: unknown } }`
- List: `{ data: T[], meta: { total: number, page: number, pageSize: number } }`

### 2.4 Error Handling

Custom error class hierarchy:
- `AppError` (base) — code, message, statusCode
- `AppError.badRequest()` → 400
- `AppError.notFound()` → 404
- `AppError.conflict()` → 409
- `AppError.rateLimited()` → 429
- `AppError.containerError()` → 502

Global handler catches: ZodError → 400, AppError → custom status, unknown → 500 + log full stack.

### 2.5 Config Validation

Zod schema validates ALL env vars on startup. Missing or invalid → process.exit(1) with clear error message. No runtime surprises.

```typescript
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().url(),
  AI_API_KEY: z.string().min(1),
  AI_BASE_URL: z.string().url().default("https://openrouter.ai/api/v1"),
  AI_MODEL: z.string().default("google/gemini-2.5-flash-lite"),
  FRONTEND_URL: z.string().url().default("http://localhost:3000"),
  LOG_LEVEL: z.enum(["trace","debug","info","warn","error","fatal"]).default("info"),
  DOCKER_SOCKET_PATH: z.string().default("/var/run/docker.sock"),
});
```

### 2.6 Structured Logging

Pino with JSON output in production, pretty-print in development. Every log entry includes requestId for tracing. Request logger middleware logs method, path, status, duration.

---

## Phase 3: Database (PostgreSQL + Drizzle)

### 3.1 Connection

postgres.js driver with connection pooling (max 20, idle timeout 20s). Drizzle ORM for type-safe queries. Migrations run automatically on startup.

### 3.2 Schema

**projects** — id, name, containerId, containerPort, containerStatus, templateType, createdAt, updatedAt

**chat_sessions** — id, projectId (FK), title, createdAt, updatedAt

**messages** — id, sessionId (FK), role (user|assistant|system), content, tokenCount, model, createdAt

**attachments** — id, messageId (FK), type (image|document), name, mimeType, size, data (bytea)

**file_snapshots** — id, projectId (FK), messageId (FK), filePath, content, operation (write|rename|delete), createdAt

**file_operations** — id, projectId (FK), messageId (FK), snapshotId (FK), type (write|rename|delete|dependency), filePath, newPath, status (pending|success|failed|rolled_back), error, createdAt

**error_logs** — id, projectId (FK), type (build|runtime|console|file_op), message, stackTrace, filePath, resolved, resolvedByMessageId (FK), createdAt

### 3.3 Key Constraints

- All FKs use `ON DELETE CASCADE`
- messages never deleted (audit trail)
- file_snapshots enable undo at any point
- error_logs track resolution (which AI message fixed it)

---

## Phase 4: Error Feedback Loop (Highest Impact on Code Quality)

This is the #1 feature that differentiates good AI code builders from bad ones.

### 4.1 Container Error Capture

Backend monitors container via `docker logs --follow`:
- Detect Next.js build errors (compilation failures, module not found)
- Detect runtime errors (unhandled exceptions, React errors)
- Parse error message + stack trace + affected file path
- Store in `error_logs` table

### 4.2 iframe Console Error Capture

Inject a small script into the preview iframe (via the Next.js template):
```javascript
// In the template's _app.tsx or layout.tsx
window.addEventListener("error", (e) => {
  window.parent.postMessage({
    type: "preview-error",
    message: e.message,
    filename: e.filename,
    lineno: e.lineno,
  }, "*");
});
```

Frontend listens via `window.addEventListener("message", ...)` and forwards to backend.

### 4.3 Auto-Error-Recovery Pipeline

When an error is detected:
1. Gom error context: message, stack trace, file path, recent changes
2. Construct recovery prompt: "Code you generated has an error: {error}. File: {path}. Fix it."
3. Send to LLM automatically (same streaming pipeline)
4. AI generates fix → server-side file ops → preview reloads
5. Max 3 retry attempts before notifying user
6. Track in error_logs: which message resolved which error

### 4.4 Operation Status Feedback

File operations are NO LONGER silent. Frontend receives:
```json
{
  "operations": [
    { "type": "write", "path": "src/app/page.tsx", "status": "success" },
    { "type": "write", "path": "src/components/Button.tsx", "status": "failed", "error": "..." }
  ],
  "canUndo": true
}
```
Each operation shows a clear success/failure indicator in the UI.

---

## Phase 5: Hybrid Context Management

### 5.1 Strategy

Replace "dump entire codebase into every prompt" with:

1. **Always send**: File tree structure (paths only, ~200 tokens)
2. **Always send**: Content of files user is currently viewing in editor
3. **On-demand**: AI can request file content via structured tool call
4. **Auto-include**: Files modified in current conversation
5. **Auto-include**: Error context from Phase 4

### 5.2 Context Builder

```typescript
// generation/context-builder.ts
async function buildContext(projectId: string, activeFiles: string[]): Promise<string> {
  const fileTree = await getFileTree(projectId);           // Paths only
  const activeContents = await readFiles(projectId, activeFiles);
  const recentChanges = await getRecentChanges(projectId); // From file_operations
  const unresolvedErrors = await getUnresolvedErrors(projectId);

  return `
File structure:
${formatTree(fileTree)}

Active files (user is viewing):
${formatContents(activeContents)}

Recent AI changes:
${formatChanges(recentChanges)}

${unresolvedErrors.length > 0 ? `
Unresolved errors:
${formatErrors(unresolvedErrors)}
` : ""}
  `;
}
```

### 5.3 On-Demand File Reading

System prompt instructs AI to use `<dec-read path="..."/>` when it needs to see a file not in context. Backend intercepts this tag, reads the file, injects content, and continues the conversation. This replaces sending 100+ files when AI only needs 3.

### 5.4 Token Reduction

Expected reduction: 70-90% for medium/large projects.
- Small project (10 files): ~2K tokens → ~800 tokens
- Medium project (50 files): ~15K tokens → ~2K tokens
- Large project (200 files): ~60K+ tokens → ~3K tokens

---

## Phase 6: Server-Side File Operations + Transactions

### 6.1 Server-Side Tag Parsing

Backend parses `<dec-write>`, `<dec-rename>`, `<dec-delete>`, `<dec-add-dependency>` from LLM response. Frontend NEVER parses or executes file operations.

```typescript
// generation/tag-parser.ts
interface FileOperation {
  type: "write" | "rename" | "delete" | "dependency";
  path: string;
  content?: string;     // for write
  newPath?: string;     // for rename
  packageName?: string; // for dependency
}

function parseOperations(llmResponse: string): FileOperation[]
```

### 6.2 Transaction Flow

```
LLM response complete
    ↓
Parse all file operations
    ↓
BEGIN TRANSACTION (PostgreSQL)
    ↓
For each affected file:
  → Read current content from container
  → INSERT into file_snapshots (backup)
    ↓
Execute operations sequentially:
  → Write/rename/delete in container
  → INSERT into file_operations (log with status)
  → If ANY operation fails:
      → Restore ALL files from snapshots
      → UPDATE file_operations SET status = 'rolled_back'
      → ROLLBACK transaction
      → Return error to frontend
    ↓
COMMIT transaction
    ↓
Return operation results to frontend
```

### 6.3 Undo API

`POST /api/v1/files/:projectId/undo` — reads most recent snapshot batch, restores files in container, marks operations as rolled_back.

---

## Phase 7: Container Pooling

### 7.1 Shared Base Image

Build once with template + all dependencies pre-installed. `docker commit` to create snapshot image. New containers clone from snapshot (~2s vs ~60s).

### 7.2 Pool Management

- On server start: pre-create 3 containers from base image
- User creates project → assign from pool (instant)
- Background worker: when pool < 2, create more
- Health check: monitor container status every 30s, replace dead containers

### 7.3 Resource Limits (Mandatory)

Every user container gets:
- Memory: 512MB max
- CPU: 1 core max
- PIDs: 256 max (prevent fork bombs)
- SecurityOpt: no-new-privileges

---

## Phase 8: Frontend Refactor

### 8.1 Project Structure

```
frontend/src/
├── app/                          # Routing only — thin pages
│   ├── (dashboard)/
│   │   ├── layout.tsx
│   │   └── projects/page.tsx
│   ├── (workspace)/
│   │   └── workspace/[projectId]/
│   │       ├── page.tsx
│   │       ├── layout.tsx
│   │       └── error.tsx
│   ├── layout.tsx
│   ├── global-error.tsx
│   └── globals.css               # Tailwind @theme tokens
├── features/                     # Domain logic
│   ├── chat/
│   │   ├── components/           # ChatPanel, ChatMessage, ChatInput, MessageList
│   │   ├── hooks/                # useStreamingChat (rAF buffer)
│   │   ├── store.ts              # Zustand: messages, isGenerating
│   │   └── types.ts
│   ├── editor/
│   │   ├── components/           # CodeEditor (lazy Monaco), FileTabs, FileTree
│   │   ├── store.ts              # Zustand: openTabs, activeTab, isDirty
│   │   └── types.ts
│   ├── preview/
│   │   ├── components/           # LivePreview (sandboxed iframe), PreviewToolbar
│   │   ├── hooks/                # usePreview (postMessage error listener)
│   │   ├── store.ts              # Zustand: url, status, errors
│   │   └── types.ts
│   └── workspace/
│       ├── components/           # WorkspaceLayout (resizable panels)
│       └── store.ts              # Zustand: sidebarOpen, activeView (persisted)
├── components/ui/                # Generic reusable
├── lib/
│   ├── api/
│   │   ├── client.ts             # Type-safe fetch wrapper
│   │   └── streaming.ts          # SSE utilities
│   └── utils/
│       ├── sanitize.ts           # DOMPurify for AI output
│       └── cn.ts
└── types/                        # Shared types (single source of truth)
```

### 8.2 State Management (Zustand, 4 Stores)

**chatStore**: messages[], isGenerating, addMessage(), appendToLastMessage(), finalizeLastMessage()
- Uses `immer` middleware for immutable updates
- Can be updated from outside React (SSE callbacks)

**editorStore**: openTabs[], activeTabPath, openFile(), closeTab(), updateContent()
- Tracks dirty state per tab
- No persistence needed (files are in container)

**previewStore**: url, status, errors[], refresh()
- Receives errors from iframe postMessage
- Triggers auto-recovery pipeline

**workspaceStore**: sidebarOpen, chatPanelOpen, previewMode, activeView
- Uses `persist` middleware — layout survives page refresh
- Stored in localStorage

### 8.3 Streaming Performance

requestAnimationFrame buffer pattern:
- SSE chunks accumulate in a mutable ref (no re-render)
- Flush to Zustand store once per animation frame (~60fps)
- Reduces re-renders from 100+/s to exactly 60/s

### 8.4 Component Performance

- `ChatMessage`: React.memo() — renders in virtualized list
- `MessageList`: @tanstack/react-virtual — only renders visible messages
- `CodeEditor`: dynamic import with ssr: false — Monaco is 2MB, lazy load
- `LivePreview`: debounce 300ms — no iframe reload per keystroke
- `WorkspaceLayout`: react-resizable-panels — resizable + persist sizes

### 8.5 Security

- ALL AI output sanitized via DOMPurify before rendering
- iframe sandbox: allow-scripts allow-same-origin allow-forms allow-popups (NO allow-top-navigation)
- CSP headers in next.config.ts
- API URL from env var (NEXT_PUBLIC_API_URL), not hardcoded

### 8.6 Design System (Tailwind @theme)

Semantic color tokens in globals.css via `@theme`:
- `--color-surface-primary`, `--color-surface-secondary`, `--color-surface-tertiary`
- `--color-border-default`, `--color-border-active`
- `--color-text-primary`, `--color-text-secondary`, `--color-text-muted`
- `--color-accent`, `--color-danger`, `--color-success`

Usage: `bg-surface-primary`, `text-text-secondary` — NOT `bg-zinc-950`, `text-gray-400`

---

## Phase 9: System Prompt Optimization

### 9.1 Review and rewrite the 1142-line prompt for:
- Clearer instructions on code quality
- Design system rules (consistent spacing, colors, typography)
- Component inventory (what shadcn/ui components are available in template)
- Error prevention (common Next.js pitfalls, "use client" rules)
- Structured output format (cleaner XML tags, less malformed output)
- On-demand file reading instruction (`<dec-read>` usage)

### 9.2 Add context-aware instructions:
- "You can see the file tree below. Request specific files with <dec-read> if needed."
- "Active errors are listed. Fix them before proceeding with new features."
- "Recent changes are shown. Be consistent with existing patterns."

---

## Phase 10: Production Infrastructure

### 10.1 Docker Compose

Single-command deployment: `docker compose up -d`

Services:
- **postgres**: PostgreSQL 16 Alpine, persistent volume
- **backend**: Hono on Bun, Docker socket mount, depends on postgres
- **frontend**: Next.js, depends on backend
- **nginx**: Reverse proxy, SSL termination, ports 80/443

### 10.2 Health Checks

`GET /health` returns:
- Database connectivity
- Docker daemon connectivity
- Container pool status
- Uptime, version

### 10.3 Graceful Shutdown

On SIGTERM/SIGINT:
- Stop accepting new requests
- Drain active SSE streams
- Close database connections
- Do NOT stop user containers (they persist independently)

### 10.4 Backup Strategy

PostgreSQL:
- pg_dump daily via cron
- WAL archiving for point-in-time recovery
- Volume persistence across deploys

---

## Dependencies

### Backend (new)
```
hono, @hono/zod-validator, zod, drizzle-orm, postgres,
pino, pino-pretty, dockerode, hono-rate-limiter, openai
```

### Frontend (new)
```
zustand, @tanstack/react-query, @tanstack/react-virtual,
react-resizable-panels, dompurify
```

### Dev
```
drizzle-kit, @types/dockerode, vitest, @testing-library/react, playwright
```

---

## Implementation Order

```
Phase 1:  Security fixes (API key, CORS)           ← prerequisite
Phase 2:  Backend migration (Express → Hono)        ← foundation
Phase 3:  Database (PostgreSQL + Drizzle)            ← persistence
Phase 4:  Error feedback loop                        ← highest impact on code quality
Phase 5:  Hybrid context management                  ← second highest impact
Phase 6:  Server-side file ops + transactions        ← reliability
Phase 7:  Container pooling                          ← UX speed
Phase 8:  Frontend refactor                          ← can parallel with 4-7
Phase 9:  System prompt optimization                 ← after 4-5 complete
Phase 10: Production infrastructure                  ← final
```

Phases 4-7 are independent and can be parallelized.
Phase 8 can start in parallel with Phase 4 (frontend structure is independent of backend features).
Phase 9 depends on Phases 4+5 (prompt needs to reference error recovery and on-demand reading).
Phase 10 is the final integration phase.

---

## Success Criteria

1. AI generates working code on first attempt >80% of the time (error feedback loop catches the rest)
2. Zero data loss across server restarts/deploys
3. Project creation <5s (container pool)
4. Token cost reduced 70%+ vs current (hybrid context)
5. Any AI change can be undone with one click
6. All file operations are atomic (no partial writes)
7. Deployable on Linux/Ubuntu via single `docker compose up`
