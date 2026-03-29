# Phase E2: Multi-Phase Generation Pipeline

## Goal

Implement the phased user flow: setup → planning (chat) → confirm plan → frontend generation (with mock data) → confirm layout → backend generation → full-stack app. Each phase has its own system prompt and UI behavior.

## User Flow

```
Step 1: Create Project
  User: name, description, type (WMS/CRM/blank)
  System: copy template, build, show preview
  Phase: "setup" → "planning"

Step 2: Planning Chat
  User: describe features in freetext
  AI: asks clarifying questions, proposes plan
  AI: outputs structured plan (pages, components, data model)
  System prompt: planning.txt (no code gen, only plan)
  Phase: "planning"

Step 3: Confirm Plan
  User: clicks "Confirm Plan" button
  System: phase → "frontend"
  AI: starts generating frontend code with MOCK DATA
  System prompt: frontend.txt (gen code, use mock data)

Step 4: Frontend Iterations
  User: "change sidebar color", "add filter to table"
  AI: modifies specific files (delta when possible)
  Build worker: rebuild → preview updates
  Phase: "frontend"

Step 5: Confirm Frontend / Request Backend
  User: clicks "Generate Backend" (optional)
  System: phase → "backend_confirm"
  AI: analyzes frontend → proposes API endpoints + DB schema
  System prompt: backend-proposal.txt

Step 6: Confirm Backend Plan
  User: confirms backend plan
  System: phase → "backend"
  AI: generates Hono routes + Drizzle schema + replaces mock data with API calls
  System prompt: backend-generation.txt

Step 7: Complete
  Phase: "complete"
  Full-stack app ready
```

## What to Implement

### 1. Phase-Specific System Prompts (4 prompts)

```
backend/templates/prompts/
├── planning.txt          # Phase 2: Ask questions, output plan, NO code
├── frontend.txt          # Phase 3-4: Gen Next.js code, use mock data
├── backend-proposal.txt  # Phase 5: Analyze FE, propose API + DB schema
└── backend-generation.txt # Phase 6: Gen Hono + Drizzle, integrate with FE
```

### 2. Phase Management in Generation Service

- Read project phase from DB before each message
- Select system prompt based on phase
- Phase transitions triggered by API calls (not AI)

### 3. Phase Transition API

```
POST /api/v1/projects/:id/phase/confirm-plan     → planning → frontend
POST /api/v1/projects/:id/phase/request-backend   → frontend → backend_confirm
POST /api/v1/projects/:id/phase/confirm-backend   → backend_confirm → backend
POST /api/v1/projects/:id/phase/complete          → backend → complete
```

### 4. Auto-Rebuild on File Change

When AI writes files via tag parser, automatically trigger rebuild so preview updates within seconds.

### 5. Build Security

- Timeout: 120s max for build
- Path validation: files only within project src/
- Already have: disk-files.service validates paths

### 6. Resource Cleanup

- Cron: delete projects with no activity for 30 days
- Track lastActivityAt in projects table

## Out of Scope

- Delta/patch updates (optimization for later)
- Shared backend runtime (Phase E4)
- Custom domains (Phase E6)
- User authentication
