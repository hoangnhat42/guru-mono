# Refactor Plan: React Vite + Express + Postgres Full-Stack Generator

> Status: **DRAFT — chờ approval trước khi thay đổi code**
> Ngày: 2026-03-15

---

## 1. Current vs Target Stack

| Layer | Hiện tại | Mục tiêu |
|---|---|---|
| **Frontend template** | `guru-nextjs-template` (Next.js App Router) | `guru-react-template` (React 19 + Vite + Bun) |
| **Package manager** | `pnpm` | `bun` |
| **Dev command** | `pnpm dev` | `bun run dev` |
| **Routing paradigm** | File-based App Router (`src/app/page.tsx`) | SPA với React Router v7 (`src/App.tsx`) |
| **Primary entry** | `src/app/page.tsx` | `src/App.tsx` |
| **Backend generation** | Không có (chỉ khi user hỏi, tạo Next.js API routes) | Express REST API riêng trong `backend/` |
| **Database** | Không có trong generated app | PostgreSQL per-project schema + Drizzle ORM |
| **Build tool** | Next.js Webpack/Turbopack | Vite 6 |
| **Stale lock file** | `.next/dev/lock` | `node_modules/.vite/` |

---

## 2. Phân tích: Cái gì thay đổi, cái gì giữ nguyên

### ✅ Giữ nguyên (không đụng vào)
- Kiến trúc Express backend của platform (`backend/src/`)
- Chat route (`routes/chat.ts`) và SSE streaming logic
- Auth flow (`routes/auth.ts`, `services/auth.ts`, `middleware/auth.ts`)
- Database platform (`db/schema.ts`, repositories) — các bảng `users`, `projects`, `messages`, v.v.
- Zustand stores và toàn bộ frontend Next.js của platform
- OpenRouter/LLM client config (`config.ts`)
- `responseProcessor.ts` — logic parse `<guru-write>`, `<guru-rename>`, `<guru-delete>` (chỉ cần update path normalization)
- `toolProcessor.ts` — logic `<load_examples>` tag
- `contextLoader.ts` — kiến trúc caching (chỉ update triggers)

### ⚠️ Cần thay đổi lớn
- `services/process.ts` — template URL, package manager, dev command, spawn env, lock file cleanup
- `services/llm.ts` — `PRIORITY_FILES`, `FORBIDDEN_PATTERNS`, thêm backend context
- `instructions/guru_core.txt` — **viết lại hoàn toàn** cho React Vite + full-stack paradigm
- `instructions/context/project_structure.md` — cấu trúc folder mới
- `instructions/context/package_information.md` — packages của `guru-react-template`
- `instructions/examples/nextjs_examples.md` → đổi thành `react_vite_examples.md`
- `contextLoader.ts` — cập nhật triggers (bỏ `nextjs_examples.md`, thêm file mới)

### 🆕 Cần thêm mới
- `services/backendProcess.ts` — spawn/manage Express backend per-project
- `services/projectDb.ts` — provision/drop per-project Postgres schema
- `instructions/examples/react_vite_examples.md`
- `instructions/examples/backend_api_examples.md`
- `instructions/examples/database_examples.md`
- `instructions/context/vite_react_documentation.md`
- `instructions/context/backend_api_documentation.md`
- `routes/containers.ts` — thêm endpoint quản lý backend process và DB schema

---

## 3. Kiến trúc mới: Full-Stack Per-Project

### Cấu trúc thư mục mỗi project được generate

```
/tmp/process-apps/{containerId}/
│
├── ── FRONTEND (React Vite) ─────────────────────
│   ├── src/
│   │   ├── App.tsx              ← entry point chính (KHÔNG phải page.tsx)
│   │   ├── main.tsx             ← React DOM render
│   │   ├── components/
│   │   │   └── ui/              ← shadcn components (read-only)
│   │   ├── pages/               ← React Router pages (optional)
│   │   ├── hooks/
│   │   ├── lib/
│   │   ├── types/
│   │   └── styles/
│   ├── index.html               ← Vite entry HTML
│   ├── vite.config.ts           ← Vite config (đọc PORT từ env)
│   ├── package.json             ← frontend deps
│   └── .env.local               ← VITE_API_URL=http://localhost:{backendPort}
│
└── ── BACKEND (Express) — CHỈ khi user yêu cầu ──
    ├── backend/
    │   ├── src/
    │   │   ├── index.ts         ← Express app entry
    │   │   ├── routes/          ← REST API routes
    │   │   ├── services/        ← Business logic
    │   │   ├── db/
    │   │   │   ├── index.ts     ← Drizzle + connection to project schema
    │   │   │   └── schema.ts    ← Generated app's DB tables
    │   │   └── middleware/
    │   └── package.json         ← backend deps (express, drizzle-orm, postgres)
```

### Process management per-project

```typescript
// Mỗi project có tối đa 2 process
interface ProjectProcesses {
  frontend: ProcessInfo;         // Vite dev server — LUÔN có
  backend?: BackendProcessInfo;  // Express server — chỉ khi user yêu cầu
}

interface BackendProcessInfo {
  port: number;
  proc: ChildProcess;
  status: "starting" | "running" | "stopped";
  ready: boolean;
}
```

### Luồng tạo project mới (updated)

```
POST /containers/create
  1. UUID → containerId
  2. git clone guru-react-template → /tmp/process-apps/{id}/
  3. bun install (trong root)
  4. Provision PostgreSQL schema: project_{id_with_underscores}
  5. Tạo .env.local với DATABASE_SCHEMA={schema_name}
  6. Spawn Vite dev server: bun run dev --port {randomPort}
  7. Lưu project vào DB (public.projects)
  8. Return { port, previewUrl }
```

### Luồng khi user chat "tạo backend API"

```
POST /chat/:containerId/messages (với "create backend", "add API", "tạo backend")
  → LLM detect từ khóa → generate:
    <guru-write file_path="backend/src/index.ts">...</guru-write>
    <guru-write file_path="backend/package.json">...</guru-write>
    <guru-write file_path="backend/src/routes/api.ts">...</guru-write>
  → responseProcessor.ts xử lý file write (path bắt đầu bằng "backend/")
  → backend không tự động spawn — user bấm "Start Backend" hoặc
  → POST /containers/:id/backend/start (endpoint mới)
    → bun install trong backend/
    → spawn Express: bun --watch backend/src/index.ts --port {backendPort}
    → ghi VITE_API_URL=http://localhost:{backendPort} vào .env.local
```

### Luồng khi user chat "thêm database"

```
Chat: "thêm PostgreSQL database cho app này"
  → LLM generate:
    <guru-write file_path="backend/src/db/schema.ts">...</guru-write>
    <guru-write file_path="backend/src/db/index.ts">...</guru-write>
    <guru-db-migrate />   ← NEW tag (optional, trigger migration)
  → LLM biết DATABASE_URL = project_{id} schema
  → Connection string inject sẵn qua env
```

---

## 4. Thay đổi chi tiết từng file

### 4.1 `services/process.ts`

```diff
- const TEMPLATE_URL = "https://github.com/beguruuu/guru-nextjs-template.git";
+ const TEMPLATE_URL = "https://github.com/beguruuu/guru-react-template.git";

- await runCommand("pnpm", ["install"], cwd);
+ await runCommand("bun", ["install"], cwd);

// spawnDevServer():
- const proc = spawn("pnpm", ["dev"], {
-   env: { PORT: String(info.port), NODE_ENV: "development", ... }
+ const proc = spawn("bun", ["run", "dev", "--port", String(info.port)], {
+   env: { PORT: String(info.port), NODE_ENV: "development", ... }

// startProcessInternal() - clean stale lock:
- const lockFile = path.join(info.cwd, ".next/dev/lock");
+ const lockDir = path.join(info.cwd, "node_modules/.vite");
+ // rm -rf node_modules/.vite thay vì .next/dev/lock

// startProcess() - reinstall nếu thiếu node_modules:
- await runCommand("pnpm", ["install"], info.cwd);
+ await runCommand("bun", ["install"], info.cwd);
```

**Thêm mới vào process.ts:**
```typescript
// Backend process management
export async function startBackendProcess(id: string): Promise<{ backendPort: number }>;
export async function stopBackendProcess(id: string): Promise<void>;
export async function getBackendProcess(id: string): Promise<BackendProcessInfo | null>;
```

### 4.2 `services/llm.ts`

```diff
- const PRIORITY_FILES = [
-   "package.json", "tailwind.config.ts", "tailwind.config.js",
-   "next.config.ts", "next.config.js", "next.config.mjs",
-   "tsconfig.json", "globals.css", "layout.tsx", "page.tsx", "db.ts"
- ];
+ const PRIORITY_FILES = [
+   "package.json",           // frontend deps
+   "vite.config.ts",         // Vite config
+   "tailwind.config.ts",
+   "tsconfig.json",
+   "index.html",             // Vite entry
+   "App.tsx",                // primary component (QUAN TRỌNG NHẤT)
+   "main.tsx",               // React DOM entry
+   "globals.css",
+   "db.ts",
+   // Backend priority files
+   "backend/package.json",
+   "backend/src/index.ts",
+   "backend/src/db/schema.ts",
+ ];

- const FORBIDDEN_PATTERNS = [
-   "node_modules", ".next", "components/ui", "bun.lock", "package-lock.json"
- ];
+ const FORBIDDEN_PATTERNS = [
+   "node_modules", "dist", ".vite", "components/ui",
+   "bun.lock", "package-lock.json", ".git"
+ ];
```

### 4.3 `instructions/guru_core.txt` — **Viết lại hoàn toàn**

**Thay đổi chính trong core instructions:**
- Xóa tất cả references đến Next.js App Router, `src/app/`, `page.tsx`, `layout.tsx`
- Thay bằng React Vite paradigm: `src/App.tsx` là entry chính
- **Rule mới về App.tsx**: Preview iframe load `/`, Vite serve `index.html` → mount `App.tsx` → đây là primary UI
- **3 modes** được define rõ:
  1. **Frontend-only** (default): React Vite, không có backend
  2. **Frontend + Backend**: khi user hỏi "tạo API", "thêm backend", "REST API"
  3. **Full-stack + Database**: khi user hỏi "database", "lưu data", "PostgreSQL"
- **Tag mới**: `<guru-backend-write>` (optional, alias cho `<guru-write>` với path `backend/`)
- Import alias: dùng `@/` cho frontend (`src/`), `@backend/` cho backend (`backend/src/`)
- **Routing**: Dùng `react-router-dom` nếu cần multi-page, không dùng file-based routing
- **Vite patterns**: `import.meta.env.VITE_*` cho env vars (không dùng `process.env` ở frontend)

### 4.4 `instructions/context/project_structure.md` — Viết lại

**Cấu trúc mới:**
```
Frontend (root):                     Backend (nếu có):
src/                                 backend/src/
├── App.tsx           ← ENTRY        ├── index.ts        ← Express app
├── main.tsx                         ├── routes/
├── components/                      ├── services/
│   └── ui/          ← read-only    ├── middleware/
├── pages/           ← React Router  └── db/
├── hooks/                               ├── index.ts    ← Drizzle client
├── lib/                                 └── schema.ts   ← App tables
├── types/
└── styles/
index.html            ← ENTRY HTML
vite.config.ts
package.json
```

**Forbidden files (updated):**
- `node_modules/`, `dist/`, `.vite/`
- `bun.lock`, `package-lock.json`
- `src/components/ui/` (shadcn, read-only)
- `index.html` (chỉ đọc, không sửa)

### 4.5 `instructions/context/package_information.md` — Viết lại

Update theo `guru-react-template/package.json`:
- React 19 + Vite 6 + TypeScript
- Bun as package manager
- TanStack Query, TanStack Table
- React Router DOM v7
- React Hook Form + Zod
- Sonner, Next-themes, Recharts, Dexie
- 30+ Radix UI components

### 4.6 `contextLoader.ts` — Update triggers

```diff
- 'nextjs_examples.md': [
-   'next.js', 'nextjs', 'app router', 'routing', 'api route',
-   'server component', 'ssr', 'ssg', 'isr', 'metadata'
- ]
+ 'react_vite_examples.md': [
+   'react', 'vite', 'component', 'routing', 'react router',
+   'spa', 'client side', 'hook', 'context', 'state'
+ ],
+ 'backend_api_examples.md': [
+   'backend', 'api', 'express', 'rest', 'endpoint', 'server',
+   'route', 'controller', 'tạo api', 'thêm backend', 'create api'
+ ],
+ 'database_examples.md': [
+   'database', 'db', 'postgres', 'postgresql', 'drizzle',
+   'table', 'schema', 'migration', 'query', 'lưu data', 'persist'
+ ]
```

---

## 5. File instruction mới cần tạo

### 5.1 `examples/react_vite_examples.md`
Thay thế `nextjs_examples.md`. Ví dụ về:
- SPA với `App.tsx` là entry
- React Router v7 setup
- State management với useState / TanStack Query
- Form handling với React Hook Form + Zod
- Component patterns (không phải Next.js Server Components)

### 5.2 `examples/backend_api_examples.md`
Ví dụ về Express REST API generation:
```
<guru-write file_path="backend/src/index.ts">
// Express app setup với CORS, json parsing, routes
</guru-write>
<guru-write file_path="backend/src/routes/items.ts">
// CRUD routes: GET /, POST /, PUT /:id, DELETE /:id
</guru-write>
<guru-add-dependency package="express" scope="backend" />
<guru-add-dependency package="cors" scope="backend" />
```
- Luôn dùng `bun --watch` để hot reload backend
- CORS origin: `http://localhost:3000` (Vite default)
- Port: đọc từ `process.env.PORT` (inject bởi platform)
- Response format chuẩn: `{ success: boolean, data: T, error?: string }`

### 5.3 `examples/database_examples.md`
Ví dụ về Drizzle + Postgres per-project schema:
```
<guru-write file_path="backend/src/db/schema.ts">
import { pgTable, uuid, varchar, timestamp } from 'drizzle-orm/pg-core';
export const items = pgTable('items', { ... });
</guru-write>
<guru-write file_path="backend/src/db/index.ts">
// Connection tới project schema (DATABASE_URL đã inject sẵn)
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
const sql = postgres(process.env.DATABASE_URL!);
export const db = drizzle(sql, { schema });
</guru-write>
<guru-add-dependency package="drizzle-orm" scope="backend" />
<guru-add-dependency package="postgres" scope="backend" />
```
- DATABASE_URL đã được inject vào `.env` của backend process (trỏ tới schema `project_{id}`)
- Không dùng migrations trong generated app (dùng `db.execute(sql\`CREATE TABLE IF NOT EXISTS...\`)`)

### 5.4 `context/vite_react_documentation.md`
- Vite config patterns (proxy, env, port)
- `import.meta.env.VITE_*` usage
- React 19 hooks cần biết
- React Router v7 setup
- Component patterns khác với Next.js

### 5.5 `context/backend_api_documentation.md`
- Express middleware stack
- CORS setup cho Vite dev proxy
- Bun runtime specifics (bun --watch, Bun.serve)
- Drizzle ORM patterns
- Environment variables inject bởi platform

---

## 6. New API Endpoints cần thêm (`routes/containers.ts`)

```typescript
// Start backend process cho một project
POST /containers/:id/backend/start
  → bun install trong backend/
  → spawn Express process
  → write VITE_API_URL vào frontend .env.local
  → return { backendPort }

// Stop backend process
POST /containers/:id/backend/stop

// Backend process status
GET /containers/:id/backend/status
  → return { running: boolean, port?: number }

// Inject backend URL vào frontend
POST /containers/:id/backend/link
  → write VITE_API_URL=http://localhost:{backendPort} vào .env.local
```

---

## 7. Database per-project Schema (`services/projectDb.ts`)

```typescript
// Khi tạo project:
await provisionProjectSchema(containerId);
// → CREATE SCHEMA IF NOT EXISTS project_{containerId_underscored}

// DATABASE_URL inject vào backend process:
const schemaUrl = `${BASE_DB_URL}?options=-csearch_path%3Dproject_${sanitize(id)}`;

// Khi xóa project:
await dropProjectSchema(containerId);
// → DROP SCHEMA IF EXISTS project_{...} CASCADE
```

---

## 8. Execution Plan: 15 bước nhỏ

> Mỗi bước ≤ 5 files. Có verification command. Không có breaking changes.

---

### **Bước 1: Update template URL + package manager trong process.ts**
Thay đổi duy nhất trong `createProcess()`:
- Template URL: `guru-nextjs-template` → `guru-react-template`
- Install: `pnpm install` → `bun install`

**Files:** `backend/src/services/process.ts`

**Verify:**
```bash
# Tạo project mới qua API, kiểm tra clone từ đúng template
curl -X POST http://localhost:9933/containers/create \
  -H "Authorization: Bearer <token>" \
  -d '{"name":"test-vite"}'
ls /tmp/process-apps/{new-id}/  # phải thấy vite.config.ts, index.html, App.tsx
```

---

### **Bước 2: Update dev command + port handling trong process.ts**
- Spawn command: `pnpm dev` → `bun run dev`
- Port: qua `--port` flag hoặc PORT env
- Stale lock cleanup: `.next/dev/lock` → `node_modules/.vite`

**Files:** `backend/src/services/process.ts`

**Verify:**
```bash
# Process should start và trả về port
curl http://localhost:9933/containers
# Preview URL phải load được Vite dev server
curl http://localhost:{vite_port}  # phải trả về HTML
```

---

### **Bước 3: Update PRIORITY_FILES + FORBIDDEN_PATTERNS trong llm.ts**
Bỏ Next.js patterns, thêm Vite/React patterns.

**Files:** `backend/src/services/llm.ts`

**Verify:**
```bash
cd backend && bunx tsc --noEmit
# Gửi chat message, xem context trong logs có đọc App.tsx và vite.config.ts không
```

---

### **Bước 4: Tạo `projectDb.ts` — per-project schema**
Thêm `provisionProjectSchema` + `dropProjectSchema` + `getProjectDbUrl`.

**Files:** `backend/src/db/projectDb.ts` *(new)*

**Verify:**
```bash
cd backend && bun scripts/test-project-schema.ts
# Expected: schema tạo và xóa thành công trong guru_db
```

---

### **Bước 5: Wire schema provisioning vào containers.ts**
- `POST /containers/create`: gọi `provisionProjectSchema` sau khi project tạo xong
- `DELETE /containers/:id`: gọi `dropProjectSchema`

**Files:** `backend/src/routes/containers.ts`

**Verify:**
```bash
# Tạo project → kiểm tra schema
psql postgresql://guru:guru@localhost:5433/guru_db \
  -c "SELECT schema_name FROM information_schema.schemata WHERE schema_name LIKE 'project_%';"
```

---

### **Bước 6: Tạo `backendProcess.ts` — spawn/manage Express per-project**
Logic tương tự `process.ts` nhưng cho backend:
- `startBackendProcess(id)`: chạy `bun --watch src/index.ts` trong `{cwd}/backend/`
- `stopBackendProcess(id)`
- `getBackendProcessInfo(id)`
- Inject DATABASE_URL (project schema) vào env khi spawn

**Files:** `backend/src/services/backendProcess.ts` *(new)*

**Verify:**
```bash
bunx tsc --noEmit  # no type errors
```

---

### **Bước 7: Thêm backend process endpoints vào containers.ts**
Thêm 3 routes:
- `POST /containers/:id/backend/start`
- `POST /containers/:id/backend/stop`
- `GET /containers/:id/backend/status`

**Files:** `backend/src/routes/containers.ts`

**Verify:**
```bash
# Test với project có sẵn backend/ folder
curl -X POST http://localhost:9933/containers/{id}/backend/start \
  -H "Authorization: Bearer <token>"
# Expected: { backendPort: 34567 }
```

---

### **Bước 8: Viết lại `guru_core.txt` cho React Vite**
Hoàn toàn xóa Next.js references, viết lại với:
- React Vite paradigm, `App.tsx` là entry
- 3 generation modes (frontend / full-stack / full-stack + DB)
- Tag mới `<guru-add-dependency scope="backend">`
- Rules về `VITE_*` env vars
- Backend file path conventions (`backend/src/`)

**Files:** `backend/src/instructions/guru_core.txt`

**Verify:**
```bash
# Gửi test message, kiểm tra LLM có dùng đúng patterns không
# Check: không còn generate next.config.ts, src/app/page.tsx
```

---

### **Bước 9: Viết lại `project_structure.md` và `package_information.md`**
Update cho React Vite template structure và package list.

**Files:**
- `backend/src/instructions/context/project_structure.md`
- `backend/src/instructions/context/package_information.md`

**Verify:**
```bash
bunx tsc --noEmit && bun run lint
```

---

### **Bước 10: Tạo `react_vite_examples.md`**
Replace `nextjs_examples.md` với React Vite examples:
- App.tsx based routing
- TanStack Query patterns
- React Hook Form + Zod
- React Router v7

**Files:** `backend/src/instructions/examples/react_vite_examples.md` *(new)*

**Verify:** Manual review — check ví dụ không dùng Next.js APIs

---

### **Bước 11: Tạo `backend_api_examples.md`**
Express REST API generation examples với correct tag syntax.

**Files:** `backend/src/instructions/examples/backend_api_examples.md` *(new)*

**Verify:** Manual review — kiểm tra tag syntax đúng, path conventions đúng

---

### **Bước 12: Tạo `database_examples.md`**
Drizzle + Postgres examples với `DATABASE_URL` từ env.

**Files:** `backend/src/instructions/examples/database_examples.md` *(new)*

**Verify:** Manual review

---

### **Bước 13: Update `contextLoader.ts` triggers**
- Xóa `nextjs_examples.md` trigger
- Thêm triggers cho `react_vite_examples.md`, `backend_api_examples.md`, `database_examples.md`
- Thêm triggers cho context files mới

**Files:** `backend/src/services/contextLoader.ts`

**Verify:**
```bash
bunx tsc --noEmit
# Test với message "thêm backend API" → phải load backend_api_examples.md
```

---

### **Bước 14: Update `responseProcessor.ts` — xử lý backend paths + scope**
- Normalize paths cho `backend/src/` prefix (không bị auto-chuyển thành `src/backend/`)
- Xử lý `<guru-add-dependency scope="backend">` → chạy `bun add` trong `{cwd}/backend/`

**Files:** `backend/src/services/responseProcessor.ts`

**Verify:**
```bash
# Gửi chat "tạo express backend", kiểm tra file được write vào backend/src/ không phải src/
ls /tmp/process-apps/{id}/backend/src/
```

---

### **Bước 15: Tạo 2 context docs + update CLAUDE.md**
- `vite_react_documentation.md`
- `backend_api_documentation.md`
- Update CLAUDE.md với lệnh mới

**Files:**
- `backend/src/instructions/context/vite_react_documentation.md` *(new)*
- `backend/src/instructions/context/backend_api_documentation.md` *(new)*
- `CLAUDE.md`

**Verify:** Manual review

---

## 9. Dependency Map (bước nào phải làm trước)

```
Bước 1 → Bước 2 (cùng file process.ts, làm tuần tự)
Bước 3 (độc lập)
Bước 4 → Bước 5 (projectDb.ts phải có trước)
Bước 6 → Bước 7 (backendProcess.ts phải có trước routes)
Bước 8 → Bước 10, 11, 12 (core instructions xong mới viết examples)
Bước 13 phải sau Bước 10, 11, 12 (cần biết tên files)
Bước 14 (độc lập, có thể làm bất kỳ lúc)
Bước 15 (làm cuối)

Parallel groups:
  [1+2] + [3] + [4+5] + [6+7]   ← infrastructure
  [8+9] + [10+11+12] + [14]     ← instructions
  [13] + [15]                   ← wiring + docs
```

---

## 10. Những điểm cần xác nhận trước khi code

**Q1 — Vite port injection**: Template `guru-react-template` có `vite.config.ts` đọc `process.env.PORT` chưa? Nếu chưa, cần update template hoặc dùng `bun run dev --port {port}` flag.

**Q2 — Backend template**: Backend Express có template Git riêng không, hay LLM generate từ đầu? Nếu generate từ đầu → `bun install` trong `backend/` chỉ chạy khi user bấm "Start Backend", không phải lúc tạo project.

**Q3 — Backend spawn command**: Dùng `bun --watch backend/src/index.ts` hay `bunx nodemon`? Bun native watcher ổn hơn cho production use.

**Q4 — `<guru-db-migrate>` tag**: Có thực sự cần tag riêng để trigger migration, hay để LLM generate code `CREATE TABLE IF NOT EXISTS` trong `index.ts` của backend (simple hơn, không cần Drizzle migration cho generated apps)?

**Q5 — Frontend proxy vs direct URL**: Khi backend chạy ở port khác, frontend gọi API qua:
- **Option A**: `VITE_API_URL=http://localhost:{backendPort}` trong `.env.local` → `fetch(import.meta.env.VITE_API_URL + '/items')`
- **Option B**: Vite proxy config trong `vite.config.ts` → `fetch('/api/items')` (rewrite đến backend)

Option A đơn giản hơn (không cần modify vite.config.ts runtime). Option B clean hơn cho user.

---

## Tóm tắt scope

| | Số files | Risk |
|---|---|---|
| Bước 1–2 | 1 file (process.ts) | Medium — critical path |
| Bước 3 | 1 file (llm.ts) | Low |
| Bước 4–5 | 2 files | Low — additive |
| Bước 6–7 | 2 files | Medium — new feature |
| Bước 8–9 | 3 files | High — core instructions |
| Bước 10–12 | 3 new files | Low — new files |
| Bước 13–14 | 2 files | Medium |
| Bước 15 | 3 files | Low |
| **Total** | **~17 files** | **Manageable** |

**Không thay đổi**: toàn bộ platform frontend (Next.js), auth, database platform, chat/SSE logic, OpenRouter config.
