# Sprint 1+2: Sandbox Foundation + UX Status Tracking

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan.

**Goal:** Complete the full-stack sandbox generation flow and add generation-mode UX with 8-status tracking, console panel, and auto-transition to workspace.

**Architecture:** Backend emits status SSE events during code generation. Frontend has two modes: generation-mode (30/70 chat/preview) during AI work, workspace-mode (editor+preview+chat) after ready. Collapsible console panel shows build logs.

**Tech Stack:** Go/Gin backend, React 19/Vite frontend, Tailwind v4, Framer Motion, SSE streaming

---

### Task 1: Backend — Add status SSE events to LLM streaming

**Files:**
- Modify: `backend-go/internal/services/llm.go`

- [ ] Step 1: In `runStream()`, emit `status:analyzing` event right after receiving user message
- [ ] Step 2: Emit `status:planning` when first AI chunk arrives
- [ ] Step 3: In command execution, emit `status:generating_backend` / `status:generating_frontend` / `status:generating_db` based on file paths in guru-write commands
- [ ] Step 4: Emit `status:building` before build recovery check
- [ ] Step 5: Emit `status:fixing_errors` when build recovery triggers
- [ ] Step 6: Emit `status:ready` when all commands succeed and build passes
- [ ] Step 7: Commit

### Task 2: Backend — Ensure full-stack auto-start on chat

**Files:**
- Modify: `backend-go/internal/services/llm.go`

- [ ] Step 1: In `runStream()`, call `EnsureFullStackReady()` before building system prompt
- [ ] Step 2: Emit status event if containers are starting
- [ ] Step 3: Commit

### Task 3: Backend — Add console/exec output streaming

**Files:**
- Modify: `backend-go/internal/services/response_processor.go`
- Modify: `backend-go/internal/services/llm.go`

- [ ] Step 1: Modify `ExecuteGuruCommands()` to return exec output results
- [ ] Step 2: Stream exec results as `type: "exec_output"` SSE events
- [ ] Step 3: Commit

### Task 4: Frontend — Generation Mode component (30/70 layout)

**Files:**
- Create: `frontend/src/app/projects/components/GenerationMode.tsx`
- Modify: `frontend/src/app/projects/components/WorkspaceDashboard.tsx`

- [ ] Step 1: Create GenerationMode component with 30% chat / 70% preview split
- [ ] Step 2: Add status tracking bar with 8 states and progress animation
- [ ] Step 3: Add "Open Workspace" button that appears on ready status
- [ ] Step 4: Commit

### Task 5: Frontend — Console Panel component

**Files:**
- Create: `frontend/src/app/projects/components/ConsolePanel.tsx`

- [ ] Step 1: Create collapsible console panel (like VS Code terminal)
- [ ] Step 2: Display build output, exec results, runtime logs
- [ ] Step 3: Auto-scroll, clear button, expand/collapse toggle
- [ ] Step 4: Commit

### Task 6: Frontend — Mode transition logic

**Files:**
- Modify: `frontend/src/app/projects/components/WorkspaceDashboard.tsx`

- [ ] Step 1: Add mode state: 'generation' | 'workspace'
- [ ] Step 2: Start in generation mode when project has no messages or is actively generating
- [ ] Step 3: Auto-transition to workspace 3s after status=ready with animation
- [ ] Step 4: Manual "Open Workspace" button for immediate switch
- [ ] Step 5: Commit

### Task 7: Frontend — Status bar with FE/BE/DB indicators

**Files:**
- Create: `frontend/src/app/projects/components/StatusBar.tsx`

- [ ] Step 1: Create StatusBar with three indicators (FE, BE, DB)
- [ ] Step 2: Poll backend status endpoint for real-time state
- [ ] Step 3: Integrate into both generation and workspace modes
- [ ] Step 4: Commit

### Task 8: Integration test — Build & deploy

- [ ] Step 1: Build backend (`go build`)
- [ ] Step 2: Build frontend (`npm run build`)
- [ ] Step 3: Fix any build errors
- [ ] Step 4: Deploy via docker-compose
- [ ] Step 5: Test: create project, send chat message, verify generation mode, status tracking, preview, console, workspace transition
- [ ] Step 6: Commit final state

