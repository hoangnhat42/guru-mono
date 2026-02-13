---
name: PostgreSQL Persistence Layer
overview: Design a full PostgreSQL persistence layer for projects, chats, and conversations in the Guru backend, replacing the current filesystem (projects.json) and in-memory (Map) storage with a relational database using Drizzle ORM.
todos:
  - id: step-1-deps
    content: Install Drizzle ORM dependencies (drizzle-orm, postgres, drizzle-kit) and create drizzle.config.ts
    status: completed
  - id: step-1-schema
    content: Create backend/src/db/schema.ts with all Drizzle table definitions and backend/src/db/index.ts with connection setup
    status: completed
  - id: step-1-migration
    content: Generate initial SQL migration via drizzle-kit and create seed script for default user
    status: completed
  - id: step-1-startup
    content: Wire DB initialization into backend/src/index.ts startup sequence (before process recovery)
    status: completed
  - id: step-2-repos
    content: "Create repository layer: projectRepository.ts, chatRepository.ts, messageRepository.ts, artifactRepository.ts"
    status: completed
  - id: step-3-project
    content: Migrate project.ts service and containers.ts routes to use projectRepository (replace projects.json)
    status: completed
  - id: step-3-chat
    content: Migrate llm.ts and chat.ts to use chatRepository + messageRepository (replace in-memory Map)
    status: completed
  - id: step-3-export
    content: Add artifact tracking to export flow via artifactRepository
    status: completed
  - id: step-4-backfill
    content: Create optional backfill script to migrate existing projects.json data into PostgreSQL
    status: completed
isProject: false
---

# PostgreSQL Persistence Layer Design for Guru Backend

---

## PHASE 1 -- Current Behavior Overview

### 1.1 Summary (how projects, chats, and conversations work today)

The Guru backend is an Express server running on Bun (port 9933) that powers a local-first AI dev environment. Projects are the top-level entity; each project is backed by a cloned Next.js template on disk at `/tmp/process-apps/{containerId}/` with a dedicated dev server process. Project **metadata** (name, description, category) is persisted in a flat JSON file at `[backend/data/projects.json](backend/data/projects.json)`, read and rewritten atomically on every CRUD operation. Process state (which containers exist on disk) is separately persisted to `/tmp/process-apps/.process-state.json` so dev servers can be recovered after a backend restart.

Chat sessions are entirely **in-memory**, stored in a `Map<string, ChatSession>` inside `[backend/src/services/llm.ts](backend/src/services/llm.ts)`. Each container gets at most one chat session (looked up by `containerId`). Messages accumulate in an array on the session object. When a user sends a message, the backend builds a system prompt from the project's file tree, sends the full conversation history to OpenRouter (Claude), processes the response for "Guru commands" (file writes, renames, deletes, dependency adds), and appends the assistant reply. Streaming uses SSE, not WebSockets. **All chat history is lost on server restart.** There is no user/auth system, no workspace concept, no database, no ORM, and no migration tooling.

### 1.2 Repository Map -- Data Flow

```mermaid
flowchart TD
    Frontend["Frontend (Next.js)"]
    ContainerRoutes["POST/GET/DELETE /containers/*"]
    ChatRoutes["POST/GET /chat/:containerId/messages"]
    ProjectService["projectService (project.ts)"]
    ProcessService["processService (process.ts)"]
    LLMService["llmService (llm.ts)"]
    FileService["fileService (file.ts)"]
    ExportService["exportService (export.ts)"]
    ResponseProcessor["responseProcessor.ts"]
    ProjectsJSON["data/projects.json"]
    ProcessState["/tmp/.process-state.json"]
    DiskFiles["/tmp/process-apps/{id}/"]
    InMemoryMap["In-memory Map chatSessions"]
    OpenRouter["OpenRouter API"]

    Frontend -->|HTTP/SSE| ContainerRoutes
    Frontend -->|HTTP/SSE| ChatRoutes
    ContainerRoutes --> ProjectService
    ContainerRoutes --> ProcessService
    ContainerRoutes --> FileService
    ContainerRoutes --> ExportService
    ChatRoutes --> LLMService
    LLMService --> ResponseProcessor
    ResponseProcessor --> FileService
    ProjectService -->|read/write| ProjectsJSON
    ProcessService -->|persist| ProcessState
    ProcessService -->|clone/spawn| DiskFiles
    FileService -->|fs ops| DiskFiles
    LLMService -->|store sessions| InMemoryMap
    LLMService -->|API call| OpenRouter
```



### 1.3 Key Files and Functions

**Project lifecycle:**


| Operation     | File                                                                    | Function                                                       |
| ------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------- |
| Create        | `[backend/src/services/project.ts:40](backend/src/services/project.ts)` | `createProject(id, name, category, containerId, description?)` |
| Get one       | `[backend/src/services/project.ts:66](backend/src/services/project.ts)` | `getProject(id)` -- looks up by `id` or `containerId`          |
| List all      | `[backend/src/services/project.ts:71](backend/src/services/project.ts)` | `getAllProjects()`                                             |
| Update        | `[backend/src/services/project.ts:75](backend/src/services/project.ts)` | `updateProject(id, updates)` -- unused by routes               |
| Delete        | `[backend/src/services/project.ts:97](backend/src/services/project.ts)` | `deleteProject(id)`                                            |
| Export        | `[backend/src/services/export.ts:9](backend/src/services/export.ts)`    | `exportProjectCode(id)` -- builds, zips, returns buffer        |
| Route handler | `[backend/src/routes/containers.ts](backend/src/routes/containers.ts)`  | All `/containers/*` endpoints                                  |


**Chat lifecycle:**


| Operation             | File                                                             | Function                                                   |
| --------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------- |
| Get/create session    | `[backend/src/services/llm.ts:275](backend/src/services/llm.ts)` | `getOrCreateChatSession(containerId)`                      |
| Send message (sync)   | `[backend/src/services/llm.ts:374](backend/src/services/llm.ts)` | `sendMessage(containerId, userMessage, attachments)`       |
| Send message (stream) | `[backend/src/services/llm.ts:472](backend/src/services/llm.ts)` | `sendMessageStream(containerId, userMessage, attachments)` |
| Get history           | `[backend/src/routes/chat.ts:72](backend/src/routes/chat.ts)`    | `GET /:containerId/messages` -- returns `session.messages` |
| Route handler         | `[backend/src/routes/chat.ts](backend/src/routes/chat.ts)`       | All `/chat/*` endpoints                                    |


**Process/container lifecycle:**


| Operation | File                                                                     | Function                                                    |
| --------- | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Create    | `[backend/src/services/process.ts:188](backend/src/services/process.ts)` | `createProcess(id)` -- git clone + pnpm install + spawn dev |
| Delete    | `[backend/src/services/process.ts:292](backend/src/services/process.ts)` | `deleteProcess(id)` -- kill + rm                            |
| Recover   | `[backend/src/services/process.ts:387](backend/src/services/process.ts)` | `recoverProcesses()` -- on startup                          |
| Get path  | `[backend/src/services/process.ts:319](backend/src/services/process.ts)` | `getProjectPath(id)`                                        |


**Background workers / startup:**


| What                     | File                                                                     | Line                                              |
| ------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------- |
| Process recovery on boot | `[backend/src/index.ts:91](backend/src/index.ts)`                        | `processService.recoverProcesses()`               |
| Auto-restart on crash    | `[backend/src/services/process.ts:134](backend/src/services/process.ts)` | `scheduleRestart(id)` with exponential backoff    |
| Preview proxy middleware | `[backend/src/index.ts:95](backend/src/index.ts)`                        | Proxies `/containers/:id/preview/*` to dev server |


---

## PHASE 2 -- PostgreSQL Design

### 2.1 Domain Model (Entities and Relationships)

```mermaid
erDiagram
    users ||--o{ projects : "owns"
    projects ||--o{ chat_sessions : "has"
    projects ||--o{ artifacts : "produces"
    projects ||--o| model_configurations : "configures"
    chat_sessions ||--o{ messages : "contains"
    chat_sessions ||--o| model_configurations : "overrides"
    chat_sessions ||--o{ artifacts : "generates"
    messages ||--o{ message_attachments : "includes"
    messages ||--o{ artifacts : "creates"

    users {
        uuid id PK
        varchar email UK
        varchar display_name
        text avatar_url
        timestamptz created_at
        timestamptz updated_at
    }
    projects {
        uuid id PK
        uuid user_id FK
        uuid container_id UK
        varchar name
        text description
        varchar category
        varchar status
        text disk_path
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at
    }
    chat_sessions {
        uuid id PK
        uuid project_id FK
        uuid container_id
        varchar title
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }
    messages {
        uuid id PK
        uuid chat_session_id FK
        varchar role
        text content
        integer token_count
        timestamptz created_at
    }
    message_attachments {
        uuid id PK
        uuid message_id FK
        varchar type
        varchar name
        varchar mime_type
        integer size
        text storage_path
        timestamptz created_at
    }
    model_configurations {
        uuid id PK
        uuid project_id FK
        uuid chat_session_id FK
        varchar provider
        varchar model_name
        text base_url
        decimal temperature
        integer max_tokens
        timestamptz created_at
        timestamptz updated_at
    }
    artifacts {
        uuid id PK
        uuid project_id FK
        uuid chat_session_id FK
        uuid message_id FK
        varchar type
        varchar name
        text file_path
        jsonb metadata
        bigint size_bytes
        timestamptz created_at
    }
```



**Entity details:**

- **users** -- Future multi-user support. A default "local" user is seeded. All projects belong to a user.
- **projects** -- Replaces `projects.json`. `container_id` is the process/container UUID (unique). `disk_path` stores the filesystem location (`/tmp/process-apps/{containerId}`). Supports soft delete via `deleted_at`.
- **chat_sessions** -- Replaces the in-memory `Map<string, ChatSession>`. One project can have multiple sessions (currently only one is active). `container_id` is denormalized for fast lookup by the existing route pattern `/:containerId/messages`.
- **messages** -- Individual messages. `role` is an enum (`user`, `assistant`, `system`). Content stored as `TEXT` (no size limit). `token_count` is nullable, populated optionally for usage tracking.
- **message_attachments** -- Attachments (images, documents) on a message. `storage_path` points to disk/object storage rather than storing base64 in DB. The `data` (base64) field from the current `Attachment` interface moves to disk; DB stores metadata only.
- **model_configurations** -- Per-project or per-session AI model overrides (provider, model name, temperature, max tokens). At least one of `project_id` or `chat_session_id` must be set.
- **artifacts** -- Tracks generated files, exports, and templates. Links to project, optionally to a chat session and message. `file_path` references disk location; `metadata` is a flexible JSONB column for extra info (e.g., export settings, command logs).

**Key relationships:**

- `users` 1:N `projects` (CASCADE delete)
- `projects` 1:N `chat_sessions` (CASCADE delete)
- `chat_sessions` 1:N `messages` (CASCADE delete)
- `messages` 1:N `message_attachments` (CASCADE delete)
- `projects` 1:N `artifacts` (CASCADE delete)
- `chat_sessions`/`messages` -> `artifacts` (SET NULL on delete -- keep artifacts even if session is cleared)

### 2.2 SQL Schema (Complete, Ready to Run)

```sql
-- ============================================================
-- Guru Backend - PostgreSQL Schema
-- PostgreSQL 15+ required
-- ============================================================

-- Enum types
CREATE TYPE message_role AS ENUM ('user', 'assistant', 'system');
CREATE TYPE project_status AS ENUM ('active', 'archived', 'deleted');
CREATE TYPE attachment_type AS ENUM ('image', 'document');
CREATE TYPE artifact_type AS ENUM ('export', 'generated_file', 'template');

-- ============================================================
-- TABLES
-- ============================================================

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) UNIQUE,
  display_name VARCHAR(255) NOT NULL DEFAULT 'Local User',
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  container_id UUID NOT NULL UNIQUE,
  name VARCHAR(255) NOT NULL,
  description TEXT,
  category VARCHAR(100) NOT NULL DEFAULT 'general',
  status project_status NOT NULL DEFAULT 'active',
  disk_path TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  container_id UUID NOT NULL,
  title VARCHAR(255),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_session_id UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role message_role NOT NULL,
  content TEXT NOT NULL,
  token_count INTEGER,
  model_used VARCHAR(255),
  duration_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  type attachment_type NOT NULL,
  name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  storage_path TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE model_configurations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  chat_session_id UUID REFERENCES chat_sessions(id) ON DELETE CASCADE,
  provider VARCHAR(100) NOT NULL DEFAULT 'openrouter',
  model_name VARCHAR(255) NOT NULL,
  base_url TEXT,
  temperature DECIMAL(3,2) DEFAULT 1.0,
  max_tokens INTEGER,
  extra_params JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT model_config_scope CHECK (
    project_id IS NOT NULL OR chat_session_id IS NOT NULL
  )
);

CREATE TABLE artifacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  chat_session_id UUID REFERENCES chat_sessions(id) ON DELETE SET NULL,
  message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  type artifact_type NOT NULL,
  name VARCHAR(255) NOT NULL,
  file_path TEXT,
  metadata JSONB DEFAULT '{}',
  size_bytes BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- INDEXES
-- ============================================================

-- Projects: query by user, search by name, sort by recent, filter active
CREATE INDEX idx_projects_user_id ON projects(user_id);
CREATE INDEX idx_projects_name ON projects USING gin (name gin_trgm_ops);
CREATE INDEX idx_projects_updated_at ON projects(updated_at DESC);
CREATE INDEX idx_projects_active ON projects(status) WHERE status = 'active' AND deleted_at IS NULL;

-- Chat sessions: query by project, by container (for current route pattern), sort by recent
CREATE INDEX idx_chat_sessions_project_id ON chat_sessions(project_id);
CREATE INDEX idx_chat_sessions_container_id ON chat_sessions(container_id);
CREATE INDEX idx_chat_sessions_updated_at ON chat_sessions(updated_at DESC);
CREATE INDEX idx_chat_sessions_active ON chat_sessions(project_id, is_active) WHERE is_active = true;

-- Messages: query by session + time (critical for pagination of long histories)
CREATE INDEX idx_messages_session_created ON messages(chat_session_id, created_at);
CREATE INDEX idx_messages_created_at ON messages(created_at);

-- Attachments: query by message
CREATE INDEX idx_message_attachments_message_id ON message_attachments(message_id);

-- Artifacts: query by project, by session
CREATE INDEX idx_artifacts_project_id ON artifacts(project_id);
CREATE INDEX idx_artifacts_chat_session_id ON artifacts(chat_session_id);

-- Model configurations: lookup by project or session
CREATE INDEX idx_model_config_project_id ON model_configurations(project_id);
CREATE INDEX idx_model_config_chat_session_id ON model_configurations(chat_session_id);

-- NOTE: The gin_trgm_ops index on projects.name requires:
-- CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- Run this before the index if trigram search on project names is desired.
-- Otherwise, replace with a standard B-tree index:
-- CREATE INDEX idx_projects_name ON projects(name);

-- ============================================================
-- SEED DATA
-- ============================================================

INSERT INTO users (id, email, display_name)
VALUES ('00000000-0000-0000-0000-000000000001', 'local@guru.dev', 'Local User');

-- ============================================================
-- UPDATED_AT TRIGGER (auto-update on row modification)
-- ============================================================

CREATE OR REPLACE FUNCTION trigger_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER set_updated_at_users
  BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

CREATE TRIGGER set_updated_at_projects
  BEFORE UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

CREATE TRIGGER set_updated_at_chat_sessions
  BEFORE UPDATE ON chat_sessions FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

CREATE TRIGGER set_updated_at_model_configurations
  BEFORE UPDATE ON model_configurations FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
```

**Design decisions:**

- **UUID primary keys** -- Already used throughout the codebase (`uuid` package). Avoids ID collisions in future multi-node/multi-user scenarios. `gen_random_uuid()` is native to PostgreSQL 13+.
- `**container_id` denormalized on `chat_sessions**` -- The existing API pattern `/:containerId/messages` queries by container ID, not project ID. This avoids an extra JOIN on every chat request.
- **Soft delete on `projects**` -- `deleted_at` column allows undo and audit. Active queries filter on `WHERE deleted_at IS NULL`.
- **Attachment data stored on disk** -- Base64 blobs (currently in the `Attachment.data` field) should be written to a storage directory (e.g., `/tmp/guru-attachments/{messageId}/{filename}`). The DB stores only the path and metadata.
- `**updated_at` triggers** -- Automatic timestamp updates via PL/pgSQL triggers, matching the manual `updatedAt = new Date().toISOString()` pattern in the current code.
- **Composite index on `messages(chat_session_id, created_at)**` -- Critical for efficient paginated message queries on long conversation histories.

### 2.3 Integration and Migration Plan

#### ORM Choice: Drizzle

**Why Drizzle over Prisma:**

- TypeScript-native schema definitions (no separate `.prisma` schema language)
- Lightweight -- no heavy code generation step, faster iteration
- Works natively with Bun runtime (no binary issues like Prisma's query engine)
- SQL-like query API matches the codebase's explicit, non-magical style
- Built-in migration support with `drizzle-kit`

#### New File Structure

```
backend/
├── drizzle.config.ts                   -- Drizzle Kit config
├── src/
│   ├── db/
│   │   ├── index.ts                    -- DB client (postgres + drizzle)
│   │   ├── schema.ts                   -- All Drizzle table definitions
│   │   ├── migrate.ts                  -- Migration runner
│   │   └── seed.ts                     -- Seed default user
│   ├── repositories/
│   │   ├── projectRepository.ts        -- Project CRUD via Drizzle
│   │   ├── chatRepository.ts           -- ChatSession CRUD via Drizzle
│   │   ├── messageRepository.ts        -- Message CRUD + pagination
│   │   └── artifactRepository.ts       -- Artifact tracking
│   ├── services/
│   │   ├── project.ts                  -- MODIFIED: delegate to repository
│   │   ├── llm.ts                      -- MODIFIED: delegate to repository
│   │   └── ... (others unchanged)
│   └── ...
├── drizzle/
│   └── 0001_initial_schema.sql         -- Generated migration
```

#### Environment Variables

Add to `.env` (and document in `.env.example`):

```
DATABASE_URL=postgresql://guru:guru@localhost:5432/guru_dev
```

Wire in `[backend/src/db/index.ts](backend/src/db/index.ts)`:

```typescript
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required");

const sql = postgres(connectionString);
export const db = drizzle(sql, { schema });
```

#### Step-by-Step Migration Path

**Step 1: Introduce DB client and schema**

- Install dependencies: `drizzle-orm`, `postgres`, `drizzle-kit`
- Create `backend/src/db/schema.ts` with Drizzle table definitions mirroring the SQL above
- Create `backend/src/db/index.ts` with connection pool
- Create `backend/drizzle.config.ts`
- Generate and run initial migration
- Seed the default local user
- Verify connection at server startup in `[backend/src/index.ts](backend/src/index.ts)`

**Step 2: Add repository layer (read/write-through)**

- Create `backend/src/repositories/projectRepository.ts`:
  - `create(data)`, `findById(id)`, `findByContainerId(containerId)`, `findAll()`, `update(id, data)`, `softDelete(id)`
- Create `backend/src/repositories/chatRepository.ts`:
  - `createSession(projectId, containerId)`, `findByContainerId(containerId)`, `findByProjectId(projectId)`, `updateActivity(sessionId)`
- Create `backend/src/repositories/messageRepository.ts`:
  - `create(sessionId, role, content, attachments?)`, `findBySessionId(sessionId, options: { limit, offset, before? })`, `countBySessionId(sessionId)`
- Create `backend/src/repositories/artifactRepository.ts`:
  - `create(data)`, `findByProjectId(projectId)`
- **Keep the current in-memory/filesystem behavior in place** alongside the new repositories (write-through: write to both DB and filesystem/memory)

**Step 3: Gradually switch API endpoints to repositories**

- **Project creation** (`[containers.ts:42](backend/src/routes/containers.ts)`):
  - Wrap `processService.createProcess()` + `projectRepository.create()` in a function
  - Remove `projectService.createProject()` call, replace with `projectRepository.create()`
  - Keep writing `projects.json` as fallback during transition
- **Project listing** (`[containers.ts:12](backend/src/routes/containers.ts)`):
  - Replace `projectService.getAllProjects()` with `projectRepository.findAll()`
- **Project deletion** (`[containers.ts:177](backend/src/routes/containers.ts)`):
  - Replace `projectService.deleteProject()` with `projectRepository.softDelete()`
  - Cascade deletes chat sessions and messages in DB automatically
- **Chat: send message** (`[llm.ts:374](backend/src/services/llm.ts)` and `[llm.ts:472](backend/src/services/llm.ts)`):
  - After `getOrCreateChatSession()`, also `chatRepository.createSession()` if new
  - After appending user message to session, also `messageRepository.create()`
  - After appending assistant message, also `messageRepository.create()` with optional `token_count` and `model_used`
  - Keep in-memory session as a hot cache; DB is the source of truth
- **Chat: get history** (`[chat.ts:72](backend/src/routes/chat.ts)`):
  - Replace `session.messages` with `messageRepository.findBySessionId()` (with pagination support)
  - Fallback to in-memory for the current session if DB is empty (migration period)
- **Project export** (`[containers.ts:386](backend/src/routes/containers.ts)`):
  - After export, create an artifact record: `artifactRepository.create({ projectId, type: 'export', ... })`

**Step 4: Backfill script (optional)**

- Script to read existing `data/projects.json` and insert into `projects` table
- Script to scan `/tmp/process-apps/` for existing containers and reconcile with DB
- No chat history to backfill (it's in-memory and ephemeral)

#### Conceptual Code Changes Per Flow

**Creating a project:**

```
Before: containers.ts -> processService.createProcess() -> projectService.createProject() -> writes projects.json
After:  containers.ts -> processService.createProcess() -> projectRepository.create() -> INSERT INTO projects
```

**Loading a project and its chat history:**

```
Before: containers.ts GET / -> projectService.getAllProjects() -> reads projects.json
        chat.ts GET /:id/messages -> llmService.getOrCreateChatSession() -> in-memory Map
After:  containers.ts GET / -> projectRepository.findAll() -> SELECT FROM projects
        chat.ts GET /:id/messages -> messageRepository.findBySessionId() -> SELECT FROM messages with pagination
```

**Sending a message:**

```
Before: llm.ts -> session.messages.push(userMsg) -> openai.create() -> session.messages.push(assistantMsg) [all in-memory]
After:  llm.ts -> messageRepository.create(userMsg) -> openai.create() -> messageRepository.create(assistantMsg)
        + keep in-memory session for current request context (hot cache)
```

**Deleting a project:**

```
Before: containers.ts -> processService.deleteProcess() -> projectService.deleteProject() -> rewrites projects.json
After:  containers.ts -> processService.deleteProcess() -> projectRepository.softDelete() -> UPDATE projects SET deleted_at = NOW()
        DB CASCADE handles chat_sessions + messages cleanup
```

**Exporting a project:**

```
Before: containers.ts -> exportService.exportProjectCode() -> returns zip buffer
After:  containers.ts -> exportService.exportProjectCode() -> artifactRepository.create({type: 'export'}) -> returns zip buffer
```

#### Files to Modify


| File                                                                   | Change                                                                               |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `[backend/package.json](backend/package.json)`                         | Add `drizzle-orm`, `postgres`, `drizzle-kit` dependencies                            |
| `[backend/src/index.ts](backend/src/index.ts)`                         | Import and initialize DB connection; run migrations on startup                       |
| `[backend/src/services/project.ts](backend/src/services/project.ts)`   | Replace filesystem reads/writes with `projectRepository` calls                       |
| `[backend/src/services/llm.ts](backend/src/services/llm.ts)`           | Add `messageRepository.create()` calls after each message; load history from DB      |
| `[backend/src/routes/containers.ts](backend/src/routes/containers.ts)` | Switch from `projectService` to `projectRepository`; add artifact tracking on export |
| `[backend/src/routes/chat.ts](backend/src/routes/chat.ts)`             | Switch `getOrCreateChatSession` to DB-backed; add pagination params                  |


### 2.4 Non-Functional Considerations

**Efficient queries for long chat histories:**

- The composite index `idx_messages_session_created ON messages(chat_session_id, created_at)` enables keyset pagination: `WHERE chat_session_id = $1 AND created_at < $cursor ORDER BY created_at DESC LIMIT $pageSize`. This is O(log n) regardless of conversation length.
- For the LLM context window, fetch only the last N messages from DB rather than loading the entire history.
- The `token_count` column enables tracking cumulative tokens per session, useful for context window management.

**Transaction boundaries:**

- **Create project:** Single transaction wrapping `INSERT INTO projects` + `INSERT INTO chat_sessions` (initial session) + `INSERT INTO model_configurations` (default config). If any step fails, all roll back.
- **Send message:** Transaction wrapping `INSERT INTO messages` (user) + `INSERT INTO messages` (assistant) + `INSERT INTO message_attachments` (if any). The in-memory session is updated only after the transaction commits.
- **Delete project:** Single `UPDATE projects SET deleted_at = NOW()` -- cascade handles the rest. Process cleanup (killing dev server, rm -rf) happens outside the transaction since it's idempotent.

**Data retention and cleanup:**

- **Soft delete** on projects (`deleted_at` column). A periodic cleanup job (e.g., cron or scheduled task) can hard-delete projects where `deleted_at < NOW() - INTERVAL '30 days'`.
- Messages are never soft-deleted individually -- they cascade with their session. If message-level deletion is needed later, add a `deleted_at` column to `messages`.
- Attachment files on disk should be cleaned up when their parent message is hard-deleted. A cleanup task can scan `message_attachments` for orphaned `storage_path` entries.

**Multi-user considerations:**

- The schema already includes `users.id` as the ownership root for all projects. Currently, a single seeded user (`00000000-0000-0000-0000-000000000001`) owns everything.
- Adding auth later requires: (1) an auth middleware that resolves `req.userId`, (2) adding `WHERE user_id = $userId` to all project queries, (3) row-level security in PostgreSQL if desired.
- The `container_id` uniqueness constraint is global (not per-user), which is correct since containers are physical processes.
- Chat sessions link to projects (which link to users), so session-level access control follows naturally.

**Connection pooling:**

- The `postgres` driver (used by Drizzle) supports connection pooling out of the box. Default pool size of 10 connections is appropriate for a local-first app. Increase to 20-50 for multi-user deployment.

**Startup sequence:**

- DB connection and migration should run before `processService.recoverProcesses()` and before Express starts listening, to ensure all routes can access the database.

