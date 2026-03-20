# AI-Python Refactor — Design Spec

**Date**: 2026-03-20
**Status**: Approved
**Scope**: Refactor ai-python to use LiteLLM + native function calling; keep backend-go unchanged

**Design Decision**: After analysis, we use LiteLLM directly instead of OpenHands SDK.
LiteLLM IS what OpenHands uses internally — we get the same multi-provider support (100+ models via OpenRouter)
without the overhead of OpenHands' Agent/Conversation/Workspace abstractions that don't fit GURU's architecture
(tools proxy to backend-go containers, not local filesystem).

---

## 1. Goal

Replace ai-python's custom infrastructure (LLM client, tool system, session management, multi-agent pipeline) with OpenHands SDK while keeping GURU's domain-specific rules (guru_core.txt) and backend-go's container orchestration intact.

**Target user**: Non-tech users who create web apps (frontend-only or full-stack React + Go + PostgreSQL) via chat.

---

## 2. What Changes

### 2.1 REMOVE (custom infrastructure → OpenHands replaces)

| Current | Why remove |
|---|---|
| `src/llm/client.py` (OpenRouter client) | OpenHands LLM wraps LiteLLM — supports 100+ providers including OpenRouter |
| `src/agents/orchestrator.py` (PM→Architect→Engineer pipeline) | Single well-prompted agent outperforms 3 sequential agents with context loss |
| `src/agents/prompts/pm.py`, `architect.py`, `engineer.py` | Replaced by single system prompt (guru_core rules) |
| `src/tools/parser.py` (guru-tag regex parser) | OpenHands uses native function calling — no XML parsing |
| `src/tools/executor.py`, `registry.py` | OpenHands Tool system (Action/Observation pattern) |
| `src/tools/plugins/*` | Replaced by custom OpenHands ToolDefinitions |
| `src/memory/session.py` (LRU session cache) | OpenHands Conversation manages state |
| `src/memory/condenser.py` | OpenHands Condenser (LLM-based summarization) |
| `src/ir/` (Intermediate Representation) | Over-engineered; modern LLMs generate code directly |
| `src/pipeline/state_machine.py` | Rigid; simplified phase tracking instead |

### 2.2 KEEP (adapt to OpenHands)

| Current | How it adapts |
|---|---|
| `guru_core.txt` + instructions/ | Becomes agent `system_message` + OpenHands skills |
| `src/recovery/build_checker.py` | Post-tool-execution hook: check build, retry with error context |
| `src/recovery/frontend_recovery.py` | Same — post-execution hook |
| `src/pipeline/phase_manager.py` | Simplified: thin wrapper that calls backend-go phase API |
| `src/knowledge/store.py` (pgvector) | Custom OpenHands Tool: `KnowledgeSearchTool` |
| `src/clients/backend_go.py` | Kept as HTTP client for custom tools to call backend-go |
| `src/events/` | Map to OpenHands events + SSE bridge to frontend |
| `src/api/routes.py` | Kept: FastAPI endpoints, now create OpenHands Conversations |
| `src/api/websocket.py` | Kept: cancellation, invalidation |

### 2.3 backend-go: NO CHANGES (except minor)

backend-go stays as-is. Only changes:
- Ensure file/exec API endpoints work with OpenHands tool calls (they already do)
- No new endpoints needed

---

## 3. Architecture

```
User → Frontend-React → backend-go (auth, containers, proxy)
                              │
                              ├── /chat/:id/messages → ai-python
                              │
                              └── /containers/:id/* (files, exec, phases)
                                        ↑
ai-python (OpenHands-based):            │
┌───────────────────────────────────────┤
│                                       │
│  FastAPI (routes.py)                  │
│    │                                  │
│    ├── POST /api/chat/stream          │
│    │     │                            │
│    │     ▼                            │
│    │  ModelRouter                     │
│    │     │ select model based on:     │
│    │     │ - task complexity           │
│    │     │ - retry count              │
│    │     │ - message length           │
│    │     ▼                            │
│    │  OpenHands Agent                 │
│    │     │ system_message: guru_core  │
│    │     │ tools: [                   │
│    │     │   WriteFileTool,     ──────┼──► backend-go PUT /files
│    │     │   ReadFileTool,      ──────┼──► backend-go GET /file
│    │     │   ListFilesTool,     ──────┼──► backend-go GET /file-tree
│    │     │   ExecCommandTool,   ──────┼──► backend-go POST /exec
│    │     │   AddDependencyTool, ──────┼──► backend-go POST /dependencies
│    │     │   KnowledgeSearchTool      │
│    │     │ ]                          │
│    │     ▼                            │
│    │  OpenHands Conversation          │
│    │     │ events → SSE stream        │
│    │     │                            │
│    │     ▼                            │
│    │  Build Recovery (post-exec hook) │
│    │     │ check build → retry if err │
│    │                                  │
│    └── GET /health                    │
│                                       │
│  PostgreSQL (sessions, knowledge)     │
└───────────────────────────────────────┘
```

---

## 4. Multi-Model Router

### 4.1 Model tiers

| Tier | Model (OpenRouter) | Use when | Input cost/M |
|---|---|---|---|
| **fast** | `google/gemini-2.0-flash-001` | Small edits, bug fixes, short messages | ~$0.075 |
| **default** | `google/gemini-2.5-flash` | New apps, full code gen, BA analysis | ~$0.15 |
| **premium** | `anthropic/claude-sonnet-4` | Fallback after 2 failures, complex requirements | ~$3.00 |

### 4.2 Routing logic

```python
def select_model(message: str, container_context: dict, retry_count: int) -> str:
    # Escalation: cheaper model failed twice → upgrade
    if retry_count >= 2:
        return "anthropic/claude-sonnet-4"

    # Small edit: short message + project already has files
    has_files = container_context.get("file_count", 0) > 3
    is_short = len(message) < 150
    edit_keywords = ["sửa", "đổi", "fix", "change", "update", "thêm", "xóa", "color", "màu"]
    is_edit = any(kw in message.lower() for kw in edit_keywords)

    if has_files and is_short and is_edit:
        return "google/gemini-2.0-flash-001"

    # Default: full code generation
    return "google/gemini-2.5-flash"
```

### 4.3 Configuration

Model tiers are configurable via environment variables:
```env
MODEL_FAST=google/gemini-2.0-flash-001
MODEL_DEFAULT=google/gemini-2.5-flash
MODEL_PREMIUM=anthropic/claude-sonnet-4
OPENROUTER_API_KEY=sk-or-...
```

---

## 5. Custom OpenHands Tools

Each tool wraps a backend-go API call. Tools use OpenHands' Action/Observation pattern with Pydantic models.

### 5.1 WriteFileTool

```
Action:  { file_path: str, content: str }
Backend: PUT /containers/{id}/files  body: { path, content }
Observation: { success: bool, message: str }
```

### 5.2 ReadFileTool

```
Action:  { file_path: str }
Backend: GET /containers/{id}/file?path={file_path}
Observation: { content: str, exists: bool }
```

### 5.3 ListFilesTool

```
Action:  { path?: str }
Backend: GET /containers/{id}/file-tree
Observation: { tree: str }  # formatted file tree
```

### 5.4 ExecCommandTool

```
Action:  { command: str, scope: "frontend" | "backend" }
Backend: POST /containers/{id}/exec  body: { command, scope }
Observation: { stdout: str, stderr: str, exit_code: int }
```

### 5.5 AddDependencyTool

```
Action:  { package: str, scope: "frontend" | "backend" }
Backend: POST /containers/{id}/dependencies  body: { package, scope }
Observation: { success: bool, output: str }
```

### 5.6 KnowledgeSearchTool

```
Action:  { query: str }
Internal: pgvector similarity search on project documents
Observation: { results: list[{content, score}] }
```

---

## 6. System Prompt Strategy

### 6.1 Always-loaded (system_message)

The agent's `system_message` includes:
- **guru_core.txt** (condensed): Core rules — no mock data, hooks in components, array commas, export default, constrained stack, frontend-first, single backend/main.go, ensureSchema pattern, security rules, path rules
- **allowed_deps.md**: Package whitelist
- **security_rules.md**: Non-negotiable security rules

Total: ~800-1000 lines. Fits well within Gemini's 1M context.

### 6.2 Dynamic context (injected per-request)

Appended to conversation based on task:
- **Project file tree** (from backend-go GET /file-tree)
- **Relevant file contents** (when editing existing code)
- **Backend status** (running/stopped)
- **Active phase** (ba/design_frontend/backend)
- **Knowledge base results** (if user uploaded documents)

### 6.3 Example files as OpenHands skills

The 12 example files (react_vite_examples.md, backend_api_examples.md, etc.) become OpenHands **skills/microagents** — loaded dynamically based on keyword triggers, same as current InstructionLoader but using OpenHands' built-in skill system.

---

## 7. Conversation & Session Management

### 7.1 OpenHands Conversation per chat session

```python
# On POST /api/chat/stream
conversation = Conversation(
    agent=agent,
    workspace=LocalWorkspace(path=f"/tmp/guru-sessions/{container_id}"),
    persistence_dir=f"/data/conversations/{container_id}",
    max_iteration_per_run=20,
)
conversation.send_message(user_message)
```

### 7.2 Session lifecycle

- **Create**: First message for a container_id creates a Conversation
- **Continue**: Subsequent messages reuse the same Conversation (events persist)
- **Condense**: OpenHands' built-in LLMSummarizingCondenser handles long conversations
- **Cleanup**: Idle conversations cleaned after configurable timeout

### 7.3 SSE bridge

OpenHands Conversation emits events. We bridge these to SSE for the frontend:

| OpenHands Event | SSE Event Type | Content |
|---|---|---|
| MessageEvent (assistant) | `assistant` | Streamed text tokens |
| ActionEvent (tool call) | `status` | "Writing file src/App.tsx..." |
| ObservationEvent (tool result) | `exec_output` | Command output, success/fail |
| AgentErrorEvent | `error` | Error message |
| ConversationEnd | `done` | Signal completion |

---

## 8. Build Recovery

### 8.1 Post-execution hook

After any WriteFileTool or ExecCommandTool completes:

1. If scope is "frontend": check Vite build status via backend-go
2. If scope is "backend": check Go build status via backend-go
3. If build fails:
   - Parse error message
   - Inject error into conversation: "Build failed: {error}. Fix the code."
   - Agent auto-retries (OpenHands agent loop handles this naturally)
   - Max 3 retries before reporting to user

### 8.2 Implementation

This is NOT a separate service. It's a **callback on tool observations**:

```python
def on_tool_observation(observation):
    if isinstance(observation, WriteFileObservation) and observation.success:
        # Check if build still passes
        build_result = check_build(container_id, scope)
        if not build_result.success:
            # Inject error as a new message in conversation
            conversation.add_observation(BuildErrorObservation(
                error=build_result.error,
                file=observation.file_path,
            ))
```

---

## 9. Phase Management (Simplified)

### 9.1 Phases stay as a concept

Non-tech users benefit from visible progress (BA → Frontend → Backend). But implementation is simpler:

- **Phase tracking**: backend-go already has phase API — keep using it
- **Phase transitions**: Agent decides when a phase is complete (no guru-tags needed)
- **Tool-based**: Agent calls a `CompletePhase` tool instead of emitting XML tags

### 9.2 CompletePhase tool

```
Action:  { phase_key: str, summary: str }
Backend: PATCH /containers/{id}/phases/{phase_key}
Observation: { completed: bool, next_phase: str | null }
```

---

## 10. New Project Structure (ai-python)

```
ai-python/
├── pyproject.toml              # Updated deps: openhands-sdk, openhands-tools
├── Dockerfile
├── .env.example
├── instructions/
│   ├── guru_core.txt           # KEPT — loaded as system_message
│   ├── examples/               # KEPT — loaded as OpenHands skills
│   └── context/                # KEPT — loaded dynamically
├── src/
│   ├── main.py                 # FastAPI app, simpler lifespan
│   ├── agent/
│   │   ├── factory.py          # Create OpenHands Agent with tools + system prompt
│   │   └── router.py           # Multi-model router logic
│   ├── tools/
│   │   ├── write_file.py       # WriteFileTool (→ backend-go)
│   │   ├── read_file.py        # ReadFileTool (→ backend-go)
│   │   ├── list_files.py       # ListFilesTool (→ backend-go)
│   │   ├── exec_command.py     # ExecCommandTool (→ backend-go)
│   │   ├── add_dependency.py   # AddDependencyTool (→ backend-go)
│   │   ├── complete_phase.py   # CompletePhase (→ backend-go)
│   │   └── knowledge.py        # KnowledgeSearchTool (pgvector)
│   ├── bridge/
│   │   ├── sse.py              # OpenHands events → SSE stream
│   │   └── recovery.py         # Build recovery callbacks
│   ├── clients/
│   │   └── backend_go.py       # KEPT — HTTP client for backend-go
│   ├── knowledge/
│   │   └── store.py            # KEPT — pgvector knowledge base
│   ├── prompts/
│   │   └── loader.py           # Load guru_core.txt + dynamic context
│   └── api/
│       ├── routes.py           # Simplified: create Conversation, stream events
│       └── websocket.py        # KEPT — cancellation
└── tests/                      # New: basic tests for tools and router
```

### Files removed (~60% reduction):
- `src/llm/` (entire directory)
- `src/agents/` (entire directory)
- `src/tools/parser.py`, `executor.py`, `registry.py`
- `src/tools/plugins/` (entire directory)
- `src/memory/` (entire directory)
- `src/ir/` (entire directory)
- `src/pipeline/state_machine.py`
- `src/events/types.py`, `bus.py` (replaced by bridge/)

---

## 11. Dependencies

### Add
```
openhands-sdk>=1.14.0
openhands-tools>=1.14.0
```

### Remove
```
tiktoken          # OpenHands handles token counting
tenacity          # OpenHands LLM has built-in retries
```

### Keep
```
fastapi, uvicorn  # API server
httpx             # backend-go client
asyncpg           # PostgreSQL
pgvector          # Knowledge base
pydantic          # Shared with OpenHands
```

---

## 12. Migration Path

### Phase 1: Foundation
- Install OpenHands SDK
- Create ModelRouter
- Create custom tools (write_file, read_file, etc.)
- Create Agent factory with guru_core system prompt

### Phase 2: Integration
- Replace chat endpoint to use OpenHands Conversation
- Build SSE bridge (OpenHands events → frontend SSE format)
- Wire build recovery as post-execution callback

### Phase 3: Cleanup
- Remove old code (llm/, agents/, tools/parser, memory/, ir/)
- Update Dockerfile and dependencies
- Test end-to-end with Gemini 2.5 Flash

### Phase 4: Polish
- Add model routing tests
- Verify all instruction files load correctly
- Test fallback escalation (Flash → Sonnet)
- Load testing with concurrent conversations

---

## 13. Risk & Mitigation

| Risk | Mitigation |
|---|---|
| OpenHands SDK breaking changes | Pin exact version, test before upgrading |
| Gemini 2.5 Flash not following guru_core rules well | Fallback to Claude Sonnet; iterate on prompt |
| Tool-use format differences between models | LiteLLM normalizes tool calls across providers |
| Session state loss | OpenHands persistence_dir saves conversation state |
| Build recovery timing | Same approach as current, just different hook mechanism |

---

## 14. Success Criteria

1. User sends "Tạo app quản lý nhân viên" → gets working React app with proper layout
2. Model router selects Gemini Flash for code gen, escalates to Claude only when needed
3. No guru-tag parsing — all file operations via native tool calls
4. Build errors auto-detected and auto-fixed (up to 3 retries)
5. Cost per request stays under $0.05 for typical app generation
6. Response latency comparable to or better than current system
