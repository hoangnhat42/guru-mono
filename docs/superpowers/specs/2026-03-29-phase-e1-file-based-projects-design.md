# Phase E1: File-Based Projects + Local Templates

## Goal

Replace Docker-per-project with file-based project storage and local templates. Projects are created instantly by copying templates to disk. Preview is served as static files via the platform's own server. No Docker needed for project creation or preview.

## Current State

- Each project = 1 Docker container (~200MB, 30-60s to create)
- Template is git-cloned from GitHub on every container build
- Preview via Docker port mapping (localhost:8001, 8002, etc.)
- Container pool pre-warms 3 containers on startup

## Target State

- Each project = 1 folder on disk (~5MB, <2s to create)
- Templates stored locally in `backend/templates/`
- Preview served by platform backend at `/preview/{projectId}/`
- No Docker containers for project lifecycle
- Docker only used for `bun install` + `next build` in isolated env (build worker)

## Scope

**In scope:**
- Local templates (frontend only for now — backend templates in Phase E4)
- File-based project storage (`/data/projects/{id}/`)
- Project creation API (copy template → instant preview)
- Build worker (background: bun install + next export)
- Static file serving for preview (`/preview/{id}/*`)
- Project phases in DB (setup → planning → frontend → ...)
- Remove Docker-per-project logic
- Remove container pool

**Out of scope (later phases):**
- Backend generation (Phase E4)
- Shared backend runtime (Phase E4)
- Multi-phase AI prompts (Phase E2)
- Custom domains (Phase E6)
- User authentication

## Architecture

```
Platform (localhost:3000 + localhost:4000)
├── Frontend (Next.js :3000) — Platform UI
├── Backend (Hono :4000) — Platform API
│   ├── POST /api/v1/projects — Copy template, return projectId
│   ├── GET /preview/{id}/* — Serve static files from /data/projects/{id}/out/
│   ├── POST /api/v1/projects/{id}/build — Trigger background build
│   ├── GET /api/v1/projects/{id}/build/status — Build progress
│   └── File operations — Write/read project files on disk
├── Build Worker — Background process: bun install + next export
├── Templates (backend/templates/frontend/) — Local starter code
└── /data/projects/{id}/ — Project files on disk
```

### Project File Structure

```
/data/projects/{projectId}/
├── src/                    ← Source code (copied from template, AI modifies)
│   ├── package.json
│   ├── next.config.ts
│   ├── tailwind.config.ts
│   ├── src/
│   │   ├── app/
│   │   │   ├── layout.tsx
│   │   │   ├── page.tsx
│   │   │   └── globals.css
│   │   └── components/
│   └── public/
├── out/                    ← Build output (next export / static HTML)
│   ├── index.html
│   ├── _next/
│   └── ...
└── project.json            ← Metadata (name, type, phase, build status)
```

### Template Structure

```
backend/templates/
├── frontend/
│   ├── base/               ← Shared across all types
│   │   ├── package.json    ← Next.js 15, React 19, Tailwind 4, Lucide
│   │   ├── next.config.ts  ← output: "export" for static
│   │   ├── tsconfig.json
│   │   ├── tailwind.config.ts
│   │   ├── postcss.config.mjs
│   │   ├── src/
│   │   │   ├── app/
│   │   │   │   ├── layout.tsx
│   │   │   │   ├── globals.css
│   │   │   │   └── page.tsx       ← "Welcome to {projectName}"
│   │   │   └── components/
│   │   │       └── ui/            ← Button, Input, Card (shadcn-like)
│   │   └── public/
│   │       └── favicon.ico
│   ├── wms/                ← Warehouse Management overlay
│   │   └── src/
│   │       ├── app/page.tsx
│   │       └── components/
│   │           ├── Sidebar.tsx
│   │           └── DataTable.tsx
│   ├── crm/                ← CRM overlay
│   │   └── src/
│   │       ├── app/page.tsx
│   │       └── components/
│   │           ├── ContactList.tsx
│   │           └── Pipeline.tsx
│   └── blank/              ← Minimal (just base)
│       └── src/
│           └── app/page.tsx
```

### Project Creation Flow

```
1. User POST /api/v1/projects { name, description, type: "wms" }
2. Backend:
   a. Generate projectId (UUID)
   b. mkdir /data/projects/{id}/src
   c. cp -r templates/frontend/base/* → /data/projects/{id}/src/
   d. cp -r templates/frontend/wms/* → /data/projects/{id}/src/ (overlay)
   e. Replace {projectName} placeholder in page.tsx
   f. Write project.json { name, type, phase: "setup", buildStatus: "pending" }
   g. INSERT into projects table
   h. Trigger background build
3. Return { projectId, previewUrl: "/preview/{id}" }
4. Build worker (background):
   a. cd /data/projects/{id}/src && bun install
   b. bun run build (next export → /data/projects/{id}/out/)
   c. Update buildStatus: "ready"
5. Preview available at /preview/{id}/ (static files from out/)
```

### Preview Serving

The backend serves static files for preview. No separate server needed:

```typescript
// Hono route
app.get("/preview/:projectId/*", async (c) => {
  const { projectId } = c.req.param();
  const filePath = c.req.path.replace(`/preview/${projectId}`, "") || "/index.html";
  const fullPath = `/data/projects/${projectId}/out${filePath}`;
  // Serve static file
});
```

### Build Worker

Background process that runs `bun install` + `next build` + `next export`:

```typescript
// Uses child_process, NOT Docker
async function buildProject(projectId: string) {
  const srcDir = `/data/projects/${projectId}/src`;
  await exec(`cd ${srcDir} && bun install`);
  await exec(`cd ${srcDir} && bun run build`); // next export → out/
  // Copy out/ to parent
  await exec(`cp -r ${srcDir}/out /data/projects/${projectId}/out`);
}
```

### DB Schema Changes

```sql
ALTER TABLE projects ADD COLUMN phase TEXT DEFAULT 'setup';
ALTER TABLE projects ADD COLUMN project_type TEXT DEFAULT 'blank';
ALTER TABLE projects ADD COLUMN description TEXT;
ALTER TABLE projects ADD COLUMN build_status TEXT DEFAULT 'pending';
ALTER TABLE projects ADD COLUMN preview_url TEXT;
```

### What Gets Removed

- `backend/src/modules/containers/container-pool.ts` — No more pooling
- `backend/src/modules/containers/container-monitor.ts` — Docker log monitoring (replace with build log monitoring)
- `backend/src/modules/containers/containers.service.ts` — Docker operations (keep only for cleanup of existing containers)
- `backend/src/Dockerfile` (the user project Dockerfile) — No more per-project Docker
- All Docker-related imports and code in routes

### What Stays

- Platform's own Docker Compose (for deploying the platform itself)
- PostgreSQL
- Hono backend structure
- Generation pipeline (chat persistence, tag parser, context builder)
- File operations service (modify to work with disk paths instead of Docker exec)

## Success Criteria

1. `POST /api/v1/projects` creates project in <2s (copy template)
2. Build completes in <30s (bun install + next export)
3. Preview accessible at `localhost:4000/preview/{projectId}/`
4. AI can write/read/delete files in project via existing file ops
5. No Docker containers created for user projects
6. Existing generation pipeline (chat, tag parser, context builder) works with file-based projects
