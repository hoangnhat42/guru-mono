# Requirements: GURU AI Service (ai-python)

**Defined:** 2026-03-18
**Core Value:** Users can chat with an AI that understands their project context, generates working code, auto-fixes build errors, and guides them through phased development -- all streamed in real-time.

## v1 Requirements

### Streaming & Communication

- [x] **STRM-01**: AI service streams LLM responses token-by-token via SSE to backend-go
- [x] **STRM-02**: AI service emits status events during processing ("analyzing", "planning", "generating_frontend", "building", "fixing_errors", "ready")
- [x] **STRM-03**: AI service exposes HTTP API for backend-go to forward chat requests
- [x] **STRM-04**: AI service supports WebSocket for bidirectional real-time updates
- [x] **STRM-05**: SSE event contract matches existing Go implementation exactly (frontend zero changes)

### LLM & Prompt Engine

- [x] **LLM-01**: AI service builds context-aware system prompts with file tree, project contents, backend status, and phase context
- [x] **LLM-02**: AI service caches context with 30-second TTL and invalidates on file changes
- [x] **LLM-03**: AI service condenses old conversation messages via summarization instead of hard-truncating
- [x] **LLM-04**: AI service routes different agent roles to different LLM models via OpenRouter
- [x] **LLM-05**: AI service calls OpenRouter API via httpx with automatic retry on rate limits and connection errors
- [x] **LLM-06**: AI service loads keyword-triggered instruction files to enrich context

### Tool Execution

- [x] **TOOL-01**: AI service parses guru-tags from LLM responses (`guru-write`, `guru-exec`, `guru-rename`, `guru-delete`, `guru-add-dependency`, `guru-db-push`)
- [x] **TOOL-02**: AI service executes parsed guru-tag commands via backend-go API (file write, command exec, etc.)
- [x] **TOOL-03**: AI service detects build/compile failures and retries with error context (max 2 retries)
- [x] **TOOL-04**: AI service executes multiple independent guru-write commands in parallel
- [x] **TOOL-05**: AI service runs code in Docker sandbox for safe isolated execution
- [x] **TOOL-06**: AI service processes `load_examples` tool calls to fetch and inject example code

### Agent & Pipeline

- [x] **AGNT-01**: AI service processes phase pipeline tags (`guru-plan`, `guru-phase-complete`, `guru-phase-start`) for multi-phase development
- [x] **AGNT-02**: AI service manages chat sessions in-memory with LRU eviction (max 15 concurrent) and DB persistence
- [x] **AGNT-03**: AI service orchestrates multi-agent pipeline (PM -> Architect -> Engineer) for structured code generation
- [x] **AGNT-04**: AI service provides extensible plugin/tool system for agent capabilities (filesystem, git, MCP)

### Knowledge & Memory

- [x] **KNOW-01**: AI service loads keyword-triggered context and examples from instruction files
- [x] **KNOW-02**: AI service retrieves relevant knowledge via embedding-based RAG search
- [x] **KNOW-03**: AI service persists agent decisions and patterns across sessions for continuity

### Infrastructure

- [x] **INFR-01**: AI service runs as Docker container alongside frontend and backend-go via docker-compose
- [x] **INFR-02**: AI service uses FastAPI with async/await throughout
- [x] **INFR-03**: AI service uses Pydantic v2 for request/response validation
- [x] **INFR-04**: AI service includes health check endpoint for container orchestration
- [x] **INFR-05**: AI service logs structured JSON for observability

## v2 Requirements

### Advanced Agent Capabilities

- **AGNT-05**: AI service supports agent-to-agent delegation (subtask assignment)
- **AGNT-06**: AI service provides visual agent execution trace for debugging
- **AGNT-07**: AI service supports custom microagent definitions via markdown config

### Production Features

- **PROD-01**: AI service integrates Langfuse for LLM observability and cost tracking
- **PROD-02**: AI service supports horizontal scaling with shared session state (Redis)
- **PROD-03**: AI service provides token budget management per request with circuit breakers

### Enhanced Capabilities

- **ENHC-01**: AI service supports native LLM function calling alongside XML tag parsing
- **ENHC-02**: AI service provides file diff preview before applying guru-write changes

## Out of Scope

| Feature | Reason |
|---------|--------|
| Direct frontend communication | ai-python talks only to backend-go; backend-go proxies to frontend |
| Container management | Stays in backend-go -- ai-python calls backend-go APIs for all container ops |
| Authentication/authorization | Handled by backend-go; ai-python trusts internal requests |
| Local model inference | OpenRouter handles all LLM access; no local GPU infra |
| Full event sourcing with replay | Over-engineering -- OpenHands moved away from this pattern |
| Generic agent framework (LangChain/CrewAI) | GURU has domain-specific patterns; custom code is cleaner |
| Direct filesystem access to containers | Security risk; all file ops go through backend-go APIs |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| STRM-01 | Phase 2 | Complete |
| STRM-02 | Phase 2 | Complete |
| STRM-03 | Phase 3 | Complete |
| STRM-04 | Phase 3 | Complete |
| STRM-05 | Phase 3 | Complete |
| LLM-01 | Phase 4 | Complete |
| LLM-02 | Phase 4 | Complete |
| LLM-03 | Phase 6 | Complete |
| LLM-04 | Phase 8 | Complete |
| LLM-05 | Phase 2 | Complete |
| LLM-06 | Phase 4 | Complete |
| TOOL-01 | Phase 5 | Complete |
| TOOL-02 | Phase 5 | Complete |
| TOOL-03 | Phase 7 | Complete |
| TOOL-04 | Phase 5 | Complete |
| TOOL-05 | Phase 9 | Complete |
| TOOL-06 | Phase 5 | Complete |
| AGNT-01 | Phase 7 | Complete |
| AGNT-02 | Phase 6 | Complete |
| AGNT-03 | Phase 8 | Complete |
| AGNT-04 | Phase 8 | Complete |
| KNOW-01 | Phase 9 | Complete |
| KNOW-02 | Phase 9 | Complete |
| KNOW-03 | Phase 9 | Complete |
| INFR-01 | Phase 1 | Complete |
| INFR-02 | Phase 1 | Complete |
| INFR-03 | Phase 1 | Complete |
| INFR-04 | Phase 1 | Complete |
| INFR-05 | Phase 1 | Complete |

**Coverage:**
- v1 requirements: 29 total
- Mapped to phases: 29
- Unmapped: 0

---
*Requirements defined: 2026-03-18*
*Last updated: 2026-03-18 after roadmap creation*
