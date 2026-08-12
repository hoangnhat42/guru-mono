# GURU Mono

GURU is a local-first AI application builder. Describe a product in chat, let an
OpenAI-compatible model update the project files, and inspect the result in a
live Next.js preview with an integrated code editor.

This repository contains the complete platform: the Next.js workspace, the
Bun/Hono API, PostgreSQL persistence, project templates, build pipeline, and the
runtime used by generated backends.

> [!IMPORTANT]
> GURU currently has no authentication or authorization. Run it only on a
> trusted local network or behind your own access-control layer.

## What works today

- Create and manage file-based Next.js projects.
- Stream AI responses over SSE using an OpenAI-compatible provider.
- Build model context from the project tree, open editor files, and recent
  changes instead of sending the entire repository on every turn.
- Apply AI-generated write, rename, and delete operations with snapshots and
  best-effort rollback when an operation fails.
- Edit project files in Monaco and switch between code, preview, and split
  workspace modes.
- Rebuild static previews automatically after AI changes.
- Feed generated API and build errors back to chat with **Ask Guru Fix**.
- Create, search, and restore project versions.
- Persist projects, chats, messages, operations, snapshots, and versions in
  PostgreSQL.

## Architecture

```mermaid
flowchart LR
    Browser[Next.js 15 workspace] -->|REST + SSE| API[Bun + Hono API]
    API --> AI[OpenAI-compatible model]
    API --> DB[(PostgreSQL + Drizzle)]
    API --> Files[data/projects/project-id]
    Files --> Queue[In-memory build queue]
    Queue --> Export[Next.js static export]
    Export --> Preview[/preview/project-id/]
    Browser --> Preview
    API --> Runtime[Shared generated-backend runtime]
    Runtime --> Generated[Generated Hono app]
    Runtime --> Schema[(Per-project PostgreSQL schema)]
```

The main runtime flow is:

1. The frontend sends a project message to `/chat/:projectId/messages`.
2. The backend combines the unified GURU prompt with the project file tree,
   active files, and recent changes.
3. The configured model streams a response containing structured file tags.
4. The backend parses those tags, snapshots affected files, applies changes,
   queues a rebuild, invalidates the generated-backend cache, and records a
   project version.
5. The frontend polls build status and reloads `/preview/:projectId/` when the
   new static export is ready.

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 15, React 19, TypeScript, Tailwind CSS 4 |
| Workspace | Monaco Editor, Zustand, React Resizable Panels |
| Backend | Bun, Hono, Zod, Pino |
| AI | OpenAI JavaScript SDK with configurable base URL and model |
| Database | PostgreSQL 16, Drizzle ORM and Drizzle Kit |
| Delivery | Docker Compose and Nginx configuration included |

## Quick start

### Prerequisites

- [Bun](https://bun.sh/)
- [Docker](https://docs.docker.com/get-docker/) for local PostgreSQL
- An API key for an OpenAI-compatible provider
- Ports `3000`, `4000`, and `5432` available

### 1. Clone and start PostgreSQL

```bash
git clone https://github.com/hoangnhat42/guru-mono.git
cd guru-mono
docker compose up -d postgres
```

### 2. Configure the backend

```bash
cp backend/.env.example backend/.env
```

Set at least `AI_API_KEY` in `backend/.env`. Change `AI_BASE_URL` and
`AI_MODEL` when your provider does not use the defaults.

### 3. Install dependencies and migrate the database

```bash
(cd backend && bun install --frozen-lockfile && bunx drizzle-kit migrate)
(cd frontend && bun install --frozen-lockfile)
```

### 4. Start GURU

```bash
./start.sh
```

Open:

- Frontend: <http://localhost:3000>
- Backend: <http://localhost:4000>
- Health check: <http://localhost:4000/health>

`start.sh` starts the two development servers. It does not install packages,
start PostgreSQL, or run migrations; complete the earlier steps once first.

## Configuration

Backend values live in `backend/.env`:

| Variable | Required | Default / purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection URL |
| `AI_API_KEY` | Yes | Provider credential |
| `AI_BASE_URL` | No | `https://openrouter.ai/api/v1` |
| `AI_MODEL` | No | `google/gemini-2.5-flash-lite` |
| `PORT` | No | Backend port, default `4000` |
| `FRONTEND_URL` | No | Allowed CORS origin, default `http://localhost:3000` |
| `LOG_LEVEL` | No | Pino log level, default `info` |
| `DATA_DIR` | No | Generated project storage; default is `../data/projects` relative to the backend process working directory |
| `DOCKER_SOCKET_PATH` | No | Used by backward-compatible container routes |

The frontend reads `NEXT_PUBLIC_API_URL` and falls back to
`http://localhost:4000` during local development.

For the checked-in Compose environment variables, start from
`.env.production.example`. The full application image path is not yet the
recommended development setup; see [Current limitations](#current-limitations).

## Repository map

```text
guru-mono/
├── frontend/src/app/                 # Next.js routes and project screens
├── frontend/src/features/            # Chat, editor, preview, workspace state
├── frontend/src/lib/api/             # REST and SSE clients
├── backend/src/index.ts              # Bun process entrypoint and route wiring
├── backend/src/app.ts                # Hono middleware and route mounts
├── backend/src/modules/generation/   # Prompt context, streaming, tag parser
├── backend/src/modules/files/        # Disk files, snapshots, transactions
├── backend/src/modules/projects/     # Projects, builds, previews, versions
├── backend/src/db/                   # Drizzle schema and migrations
├── backend/templates/                # Generated frontend/backend templates
├── data/projects/                    # Generated workspaces; gitignored
├── docker-compose.yml
└── nginx.conf
```

The reliable wiring entrypoints are `backend/src/index.ts`,
`backend/src/app.ts`, `frontend/src/app/page.tsx`, and
`frontend/src/app/projects/[containerId]/page.tsx`.

## HTTP surface

| Route | Purpose |
| --- | --- |
| `GET /health` | API and database health |
| `/api/v1/projects/*` | Project CRUD, builds, phases, and versions |
| `/api/v1/containers/*` | Container compatibility API |
| `/api/v1/files/*` | File operations API |
| `/api/v1/generate/*` | Versioned generation API |
| `/chat/:projectId/messages` | Current frontend chat history and SSE generation |
| `/containers/:projectId/*` | Backward-compatible file/editor routes |
| `/preview/:projectId/*` | Generated static preview and preview API proxy |
| `/runtime/:projectId/api/*` | Experimental generated Hono backend runtime |

## Development commands

```bash
# Backend
cd backend
bun src/index.ts
bunx drizzle-kit generate   # after changing the Drizzle schema
bunx drizzle-kit migrate

# Frontend
cd frontend
bun dev
bun run build
```

With the documented local launch path, generated project files live outside
the application source under `data/projects/<project-id>/`. Set `DATA_DIR`
explicitly for any other working directory. Database state lives in the
`pgdata` Docker volume when PostgreSQL is started through Compose.

## Current limitations

- The build queue is process-local, non-durable, and builds one project at a
  time.
- File rollback is snapshot-backed and best effort, not a filesystem/database
  transaction.
- AI dependency tags are parsed but package installation is not implemented for
  file-based projects.
- Project export is visible in the UI but is not implemented for file-based
  projects.
- The generated-backend phase is not exposed by the active workspace flow and
  its shared runtime should be treated as experimental.
- The backend and frontend Dockerfiles currently reference a different Bun
  lockfile name than the repository contains. Compose also lacks persistent
  generated-project storage and Nginx routes for `/preview` and `/runtime`; use
  the local development path above until that delivery path is aligned.

## Security

- Do not expose the backend directly to the public internet: mutation and
  generated-runtime routes have no access control.
- Keep API keys in ignored `.env` files and rotate any credential that has ever
  been committed.
- The legacy container routes can access the Docker socket. Only mount it in an
  isolated, trusted environment.
- Generated applications execute model-produced code. Use a disposable machine
  or VM for untrusted prompts and projects.

## Acknowledgements and license

GURU is derived from [December](https://github.com/ntegrals/december). The
upstream attribution is retained in [LICENCE](LICENCE).

Distributed under the MIT License. See [LICENCE](LICENCE).
