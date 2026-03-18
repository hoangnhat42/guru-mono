# Roadmap: GURU AI Service (ai-python)

## Overview

This roadmap delivers the ai-python service in 9 phases, progressing from bare infrastructure through Go-parity chat and into Python-exclusive capabilities (multi-agent, RAG). Phase 1 establishes the FastAPI skeleton and Docker integration. Phases 2-3 deliver streaming and API connectivity. Phase 4-5 build the prompt engine and tool execution layer. Phase 6 adds session management. Phase 7 completes Go-parity with build recovery and phase pipeline. Phases 8-9 deliver the Python migration payoff: multi-agent orchestration, sandbox execution, and knowledge retrieval.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [x] **Phase 1: Project Scaffold & Infrastructure** - FastAPI skeleton, Docker integration, Pydantic models, health check, structured logging (completed 2026-03-18)
- [x] **Phase 2: LLM Client & Streaming** - OpenRouter httpx client with token-by-token SSE streaming and status events (completed 2026-03-18)
- [ ] **Phase 3: SSE Contract & API Gateway** - HTTP API and WebSocket endpoints matching exact Go SSE event contract
- [x] **Phase 4: Context & Prompt Engine** - System prompt assembly with file tree, project contents, context cache, keyword-triggered loading (completed 2026-03-18)
- [ ] **Phase 5: Guru-Tag Parsing & Tool Execution** - XML tag parsing, tool dispatch to backend-go, parallel writes, example loading
- [ ] **Phase 6: Session & Memory Management** - In-memory LRU sessions with DB persistence and conversation condensation
- [x] **Phase 7: Build Recovery & Phase Pipeline** - Auto-fix compile errors with retry loop, phase pipeline tag processing (completed 2026-03-18)
- [x] **Phase 8: Multi-Agent Orchestration** - PM to Architect to Engineer pipeline, plugin system, per-agent model routing (completed 2026-03-18)
- [ ] **Phase 9: Sandbox & Knowledge Base** - Docker sandbox for safe execution, keyword context, RAG retrieval, cross-session memory

## Phase Details

### Phase 1: Project Scaffold & Infrastructure
**Goal**: A running FastAPI service in Docker that responds to health checks and logs structured JSON
**Depends on**: Nothing (first phase)
**Requirements**: INFR-01, INFR-02, INFR-03, INFR-04, INFR-05
**Success Criteria** (what must be TRUE):
  1. Running `docker-compose up` starts ai-python alongside frontend and backend-go with networking between them
  2. `GET /health` returns 200 with service status and version info
  3. All request/response payloads validated by Pydantic v2 models (invalid payloads return 422)
  4. Application logs are structured JSON output visible in docker-compose logs
  5. All route handlers use async/await (no blocking calls in the event loop)
**Plans**: 2 plans

Plans:
- [ ] 01-01-PLAN.md — FastAPI app with config, logging, health endpoint, Pydantic models, and test suite
- [ ] 01-02-PLAN.md — Dockerfile, docker-compose integration, and deploy.sh update

### Phase 2: LLM Client & Streaming
**Goal**: The service can call OpenRouter and stream LLM tokens back as SSE events with processing status updates
**Depends on**: Phase 1
**Requirements**: LLM-05, STRM-01, STRM-02
**Success Criteria** (what must be TRUE):
  1. Sending a prompt to the service produces a token-by-token SSE stream from OpenRouter via httpx
  2. Status events ("analyzing", "generating", "ready") appear in the SSE stream at appropriate processing stages
  3. Rate limit errors and connection failures from OpenRouter trigger automatic retry with backoff
  4. SSE connections are properly closed on client disconnect or error (no resource leaks)
**Plans**: 3 plans

Plans:
- [ ] 02-01-PLAN.md — Dependencies, Pydantic models, config, event bus, and test fixtures
- [ ] 02-02-PLAN.md — OpenRouter httpx client with tenacity retry and unit tests
- [ ] 02-03-PLAN.md — SSE streaming endpoint, chat pipeline, and integration tests

### Phase 3: SSE Contract & API Gateway
**Goal**: Backend-go can forward chat requests to ai-python and relay SSE streams to frontend with zero frontend changes
**Depends on**: Phase 2
**Requirements**: STRM-03, STRM-04, STRM-05
**Success Criteria** (what must be TRUE):
  1. Backend-go can POST a chat request to ai-python HTTP endpoint and receive an SSE stream
  2. WebSocket endpoint accepts bidirectional real-time updates between backend-go and ai-python
  3. SSE event types and JSON field names match the Go implementation exactly (user, assistant, status, exec_output, phase_update, done, error)
  4. Frontend receives identical SSE payloads whether backend-go routes to Go LLM service or ai-python
**Plans**: 2 plans

Plans:
- [ ] 03-01-PLAN.md — SSE event contract models, typed event bus, [DONE] signal, and contract tests
- [ ] 03-02-PLAN.md — WebSocket endpoint, header middleware, and integration tests

### Phase 4: Context & Prompt Engine
**Goal**: AI responses are context-aware, incorporating project file tree, file contents, backend status, and keyword-triggered instructions
**Depends on**: Phase 3
**Requirements**: LLM-01, LLM-02, LLM-06
**Success Criteria** (what must be TRUE):
  1. System prompts include current file tree, relevant file contents, and backend container status fetched from backend-go
  2. Context is cached with 30-second TTL and invalidated when file changes are detected
  3. Keyword-triggered instruction files are loaded and injected into the prompt when user messages match keywords
  4. Context assembly fetches multiple backend-go endpoints in parallel (not sequentially)
**Plans**: 2 plans

Plans:
- [ ] 04-01-PLAN.md — BackendGoClient, InstructionLoader, Go-equivalent constants, config, and docker-compose volume mount
- [ ] 04-02-PLAN.md — ContextBuilder with TTL cache, parallel fetching, smart context, and pipeline integration

### Phase 5: Guru-Tag Parsing & Tool Execution
**Goal**: LLM-generated code is automatically written to files, dependencies installed, and commands executed via backend-go
**Depends on**: Phase 4
**Requirements**: TOOL-01, TOOL-02, TOOL-04, TOOL-06
**Success Criteria** (what must be TRUE):
  1. All guru-tags (guru-write, guru-exec, guru-rename, guru-delete, guru-add-dependency, guru-db-push) are correctly parsed from LLM response text
  2. Parsed tool commands are dispatched to backend-go APIs and results are streamed back as exec_output events
  3. Multiple independent guru-write commands within a single response execute in parallel
  4. `load_examples` tool calls fetch example code and inject it into subsequent LLM context
**Plans**: 3 plans

Plans:
- [ ] 05-01-PLAN.md — Guru-tag parser with data models, regex patterns, file path normalization, and tests
- [ ] 05-02-PLAN.md — ToolExecutor with BackendGoClient write extensions, parallel execution, and tests
- [ ] 05-03-PLAN.md — Pipeline integration with tool call follow-up, guru-tag execution, and event streaming

### Phase 6: Session & Memory Management
**Goal**: Chat conversations persist across requests with intelligent memory management that avoids token overflow
**Depends on**: Phase 5
**Requirements**: AGNT-02, LLM-03
**Success Criteria** (what must be TRUE):
  1. Chat sessions maintain conversation history in-memory with LRU eviction at 15 concurrent sessions
  2. Sessions persist to database so conversations survive service restarts
  3. Old messages are summarized via LLM condensation instead of being hard-truncated
  4. Session memory stays within token budget for the active model's context window
**Plans**: 3 plans

Plans:
- [ ] 06-01-PLAN.md — Dependencies, config, DB pool, memory types, MessageStore, and docker-compose wiring
- [ ] 06-02-PLAN.md — SessionManager with LRU cache and Condenser with LLM summarization
- [ ] 06-03-PLAN.md — Pipeline integration with session history, condensation, and lifespan wiring

### Phase 7: Build Recovery & Phase Pipeline
**Goal**: Generated code that fails to compile is automatically retried, and multi-phase projects advance through stages automatically
**Depends on**: Phase 6
**Requirements**: TOOL-03, AGNT-01
**Success Criteria** (what must be TRUE):
  1. When a build/compile command fails, the error output is fed back to the LLM for an auto-fix attempt (max 2 retries)
  2. Phase pipeline tags (guru-plan, guru-phase-complete, guru-phase-start) are parsed and trigger phase state transitions
  3. Phase advancement emits phase_update SSE events visible to the frontend
  4. After 2 failed retries, the error is reported to the user with context instead of silently failing
**Plans**: 3 plans

Plans:
- [ ] 07-01-PLAN.md — Phase tag models, parser extension, and BackendGoClient phase API methods
- [ ] 07-02-PLAN.md — BuildRecoveryService with retry loop and PhaseManager with state transitions
- [ ] 07-03-PLAN.md — Pipeline integration with build recovery and phase management wiring

### Phase 8: Multi-Agent Orchestration
**Goal**: Complex requests are decomposed by a PM agent, designed by an Architect agent, and implemented by an Engineer agent with role-specific models
**Depends on**: Phase 7
**Requirements**: AGNT-03, AGNT-04, LLM-04
**Success Criteria** (what must be TRUE):
  1. A user request triggers the PM-Architect-Engineer pipeline, with each agent producing observable output in the SSE stream
  2. Different agent roles route to different OpenRouter models (e.g., reasoning model for architecture, coding model for implementation)
  3. Plugin/tool system allows adding new agent capabilities (filesystem, git, MCP) without modifying core orchestration code
  4. Agent handoffs preserve conversation context and decisions from prior agents in the pipeline
**Plans**: 2 plans

Plans:
- [ ] 08-01-PLAN.md — Agent config types, tool plugin registry, model override in OpenRouterClient, per-agent Settings
- [ ] 08-02-PLAN.md — AgentOrchestrator, agent prompts, route wiring, lifespan setup, and pipeline integration

### Phase 9: Sandbox & Knowledge Base
**Goal**: Agent code runs in isolated Docker sandboxes, and domain knowledge enhances AI responses via keyword matching and embedding search
**Depends on**: Phase 8
**Requirements**: TOOL-05, KNOW-01, KNOW-02, KNOW-03
**Success Criteria** (what must be TRUE):
  1. Code execution from agents runs inside a Docker sandbox container, isolated from the ai-python service
  2. Keyword-triggered context documents are loaded and injected when user messages match configured patterns
  3. Embedding-based RAG search retrieves relevant knowledge documents ranked by similarity
  4. Agent decisions and learned patterns persist across sessions and inform future responses
**Plans**: 4 plans

Plans:
- [ ] 09-01-PLAN.md — Docker sandbox plugin with isolated container execution, resource limits, and tests
- [ ] 09-02-PLAN.md — Knowledge types, embedding client, KnowledgeStore with pgvector CRUD and chunking
- [ ] 09-03-PLAN.md — InstructionLoader DB triggers, ContextBuilder RAG search, and lifespan wiring
- [ ] 09-04-PLAN.md — Agent memory persistence with ContextBuilder integration

## Progress

**Execution Order:**
Phases execute in numeric order: 1 > 2 > 3 > 4 > 5 > 6 > 7 > 8 > 9

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Project Scaffold & Infrastructure | 2/2 | Complete   | 2026-03-18 |
| 2. LLM Client & Streaming | 3/3 | Complete   | 2026-03-18 |
| 3. SSE Contract & API Gateway | 0/2 | Not started | - |
| 4. Context & Prompt Engine | 2/2 | Complete   | 2026-03-18 |
| 5. Guru-Tag Parsing & Tool Execution | 0/3 | Not started | - |
| 6. Session & Memory Management | 1/3 | In Progress|  |
| 7. Build Recovery & Phase Pipeline | 3/3 | Complete   | 2026-03-18 |
| 8. Multi-Agent Orchestration | 2/2 | Complete   | 2026-03-18 |
| 9. Sandbox & Knowledge Base | 0/4 | Not started | - |
