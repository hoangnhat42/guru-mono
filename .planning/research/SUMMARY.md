# Project Research Summary

**Project:** ai-python (GURU AI Service)
**Domain:** Python AI microservice replacing Go LLM service for a full-stack AI development platform
**Researched:** 2026-03-18
**Confidence:** HIGH

## Executive Summary

The GURU ai-python service is a migration and capability expansion of an existing Go-based LLM service. The Go service already implements a working AI chat pipeline with SSE streaming, guru-tag parsing, phase pipeline management, build error recovery, and context-aware system prompt assembly (~1200 lines across `llm.go`, `response_processor.go`, `tool_processor.go`, `context_loader.go`). The Python rewrite exists to unlock multi-agent orchestration (PM -> Architect -> Engineer pipeline), conversation condensation, and RAG-based context retrieval — capabilities that are difficult to express cleanly in Go.

The recommended approach is a layered FastAPI service using httpx for OpenRouter streaming, asyncpg for shared PostgreSQL access, Pydantic v2 for all data contracts, and a custom lightweight agent loop rather than any framework (LangChain, CrewAI). The architecture follows OpenHands SDK v1 patterns: stateless agents with immutable configs, a per-conversation async event bus, and an action-observation tool contract. The critical constraint is that ai-python must speak the same SSE event protocol as the current Go service so the Next.js frontend requires zero changes.

The primary risk is regressions during migration — particularly SSE contract drift, guru-tag regex porting bugs, and context window management. These are all detectable with integration tests that compare Go and Python output side-by-side. The secondary risk is the event loop blocking pattern endemic to async Python: one accidental synchronous call freezes all concurrent streams. Both risks are mitigable with disciplined library choices (httpx, asyncpg, asyncio.to_thread) and early integration testing against the real backend-go service.

## Key Findings

### Recommended Stack

The stack centers on FastAPI 0.115+ as the ASGI framework, Uvicorn 0.30+ as the server, and Pydantic v2 for all models. LLM communication uses httpx 0.27+ with typed wrappers around the OpenRouter chat completions API directly — the `openrouter-py` SDK is too thin and immature to depend on. Token budgeting uses tiktoken. Database access uses asyncpg for direct PostgreSQL access to the shared DB that backend-go already manages.

No agent framework is used. The Go codebase demonstrates the actual complexity is ~1200 lines — manageable with purpose-built code. LangChain and CrewAI would fight GURU's custom guru-tag contracts and streaming protocol at every turn.

**Core technologies:**
- **FastAPI 0.115+**: HTTP/SSE framework — async-native, Pydantic-integrated, industry standard for Python AI services
- **httpx 0.27+**: All outbound HTTP (OpenRouter streaming, backend-go API calls) — async, connection pooling, no event loop blocking
- **Pydantic v2**: All data models and contracts — FastAPI-native, fastest validation, best IDE support
- **asyncpg 0.29+**: PostgreSQL access — async driver for shared DB, no blocking I/O
- **sse-starlette 2.x**: SSE response helpers — cleaner than raw StreamingResponse
- **tiktoken 0.7+**: Token counting — accurate context window budget management
- **structlog 24.x**: Structured JSON logging — consistent observability
- **sentence-transformers 3.x** (Phase 4 only): Embeddings for RAG retrieval

### Expected Features

**Must have (table stakes — replaces Go service, missing = regression):**
- SSE streaming chat matching the exact `StreamEvent` contract: `user`, `assistant`, `status`, `exec_output`, `phase_update`, `done`, `error` event types
- System prompt assembly with project context (file tree, file contents, backend status, phase state, knowledge docs)
- Guru-tag parsing and execution: `guru-write`, `guru-exec`, `guru-rename`, `guru-delete`, `guru-add-dependency`, `guru-db-push`, `guru-plan`, `guru-phase-complete`, `guru-phase-start`
- Build error auto-recovery (detect compile failure, feed to LLM, max 2 retries)
- Phase pipeline management (guru-plan/phase-complete/phase-start tag processing)
- Session management with LRU eviction (max 15 concurrent, DB persistence)
- Context cache with 30-second TTL
- Keyword-triggered example/context loading
- Status events during processing

**Should have (differentiators — justify the Python migration):**
- Multi-agent orchestration: PM -> Architect -> Engineer pipeline
- Conversation condensation: summarize old messages instead of hard-truncating at 30
- Model routing per agent role: different OpenRouter models for architecture vs code gen vs summaries
- Parallel tool execution: concurrent guru-write commands (asyncio makes this natural)
- Structured tool calling with XML tag fallback

**Defer (v2+):**
- Agent memory across sessions (high complexity, not blocking user flows)
- RAG / embedding-based knowledge retrieval (current keyword matching works adequately for launch)

### Architecture Approach

The ai-python service uses a layered event-driven architecture: API Gateway -> Agent Orchestrator -> (LLM Client | Tool Registry | Context Builder | Memory Manager). Components communicate through typed events on a per-conversation async queue — not a global pub/sub (OpenHands v1 explicitly moved away from global EventStream due to async ordering issues). Agents are stateless pure specs (immutable AgentConfig); all mutable state lives in ConversationState. Tool interactions follow the action-observation contract: Agent emits Action (intent) -> Executor runs it -> Observation returned to agent. ai-python never touches container filesystems directly — all file and container operations go through backend-go HTTP APIs.

**Major components:**
1. **API Gateway** (`src/api/`) — FastAPI routes, SSE streaming to backend-go, request validation
2. **Agent Orchestrator** (`src/agents/orchestrator.py`) — multi-agent pipeline (PM -> Architect -> Engineer), turn management, phase advancement
3. **LLM Client** (`src/llm/`) — OpenRouter httpx wrapper, streaming, token counting, model routing
4. **Tool Registry + Response Processor** (`src/tools/`) — guru-tag XML parsing (migrated from Go), action-observation contract, file/exec/dependency tools
5. **Context Builder** (`src/prompts/context_builder.py`) — system prompt assembly via parallel backend-go API calls
6. **Memory Manager** (`src/memory/`) — session LRU, message persistence, conversation condensation
7. **Event Bus** (`src/events/`) — per-conversation async queue for status events and token streaming
8. **Backend-Go Client** (`src/clients/backend_go.py`) — HTTP client for all container/file operations

### Critical Pitfalls

1. **SSE contract drift** — Extract exact Go event schema into Pydantic models first. Write integration tests comparing Go and Python SSE output for every event type before any feature work.
2. **Blocking the asyncio event loop** — Use httpx (not requests), asyncpg (not psycopg2), and asyncio.to_thread() for regex/CPU work. Lint for sync imports. One blocking call freezes all concurrent streams.
3. **Guru-tag regex porting bugs** — Port the Go test cases (or generate them from corpus) before porting the implementation. Python and Go regex engines have subtle differences (greedy matching, group indexing, (?s) flag).
4. **Context window overflow** — Implement token counting with tiktoken from Phase 1, not as an afterthought. Different models have different limits; model routing per agent requires per-agent budgets.
5. **Concurrent tool execution races** — Execute tool commands sequentially by default (matching current Go behavior). Only enable parallel execution as explicit opt-in with dependency analysis.

## Implications for Roadmap

Based on combined research, the architecture's dependency layers directly dictate build order. The key insight from ARCHITECTURE.md: Phase 2 produces a working single-agent chat that can replace the Go LLM service. Phases 3-5 add capabilities beyond current Go behavior.

### Phase 1: Foundation

**Rationale:** Core infrastructure with no dependencies. Everything else builds on this layer. Docker networking and backend-go connectivity must be validated before building complex features — Pitfall 12 (docker-compose networking) bites late if not addressed early.
**Delivers:** FastAPI skeleton, OpenRouter streaming client, in-memory session store, event bus, health check, docker-compose integration with backend-go
**Addresses:** SSE streaming infrastructure, session management foundation, Docker networking
**Avoids:** Pitfall 12 (Docker networking failures discovered late), Pitfall 2 (event loop blocking — establish async patterns from day one)

### Phase 2: Core Chat Pipeline (Go Service Parity)

**Rationale:** This phase produces a working replacement for the Go AI service. All table-stakes features assembled into an end-to-end pipeline. SSE contract must be validated against the running frontend in this phase. This is the minimum viable migration target.
**Delivers:** Full SSE chat with system prompt, guru-tag parsing, tool execution (file write, exec, dependencies), build error recovery, phase pipeline processing — feature parity with Go service
**Addresses:** All 10 table-stakes features from FEATURES.md
**Avoids:** Pitfall 1 (SSE contract drift — validate against frontend), Pitfall 3 (guru-tag regex bugs — test-first port from Go), Pitfall 4 (token overflow — tiktoken from the start)

### Phase 3: Context and Execution Fidelity

**Rationale:** Deepens context assembly and tool execution to match Go's full sophistication. Keyword-triggered examples, file path normalization, session persistence, and build recovery are all pattern-ports that need careful comparison against Go behavior. Requires backend-go to expose internal API routes — parallel Go-side work may be needed.
**Delivers:** Full context builder with parallel backend-go API calls, sandbox client, complete tool set, build recovery loop, instruction/example file loading
**Addresses:** Context cache with TTL, keyword-triggered context loading, file path normalization (Pitfall 10), session state persistence (Pitfall 6)
**Avoids:** Pitfall 9 (instruction files not found in Docker — mount/copy during build), Pitfall 6 (session divergence — decide sync vs async persistence here)

### Phase 4: Multi-Agent Orchestration and Intelligence

**Rationale:** The core reason for the Python migration. Builds on the stable single-agent pipeline with a multi-agent orchestrator and conversation condensation. Higher complexity — stateless agent pattern (Architecture Pattern 1) must be enforced to prevent state corruption.
**Delivers:** PM -> Architect -> Engineer pipeline, conversation condensation, model routing per agent role, parallel tool execution
**Addresses:** All differentiator features from FEATURES.md
**Avoids:** Anti-Pattern 3 (generic agent framework — custom lightweight loop), Anti-Pattern 5 (shared state between agents)

### Phase 5: Production Hardening

**Rationale:** Observability, error handling, and WebSocket support complete the service for production. These are separable from feature work and best addressed after the feature set is stable.
**Delivers:** Structured logging (structlog), retry logic, graceful degradation, WebSocket support, metrics/tracing, multi-worker uvicorn config
**Addresses:** Pitfall 8 (memory leaks from unclosed SSE connections), Pitfall 5 (concurrent tool execution races — formalize safe parallelism here)

### Phase 6: RAG and Knowledge Base (Optional)

**Rationale:** Deferred because current keyword matching works adequately and sentence-transformers adds significant dependency weight. Only warranted if knowledge retrieval quality is validated as a user-visible problem after launch.
**Delivers:** Embedding-based document retrieval, vector similarity search, upgraded context relevance
**Addresses:** Knowledge base search (differentiator from FEATURES.md), replaces keyword-only matching

### Phase Ordering Rationale

- Phase 1 before Phase 2: Event bus, LLM client, and session store must exist before the pipeline can be assembled. Docker networking validated before complex feature work.
- Phase 2 before Phase 3: Context builder and tool execution depend on the basic agent loop and SSE pipeline being stable. Cannot test context assembly without streaming working.
- Phase 3 before Phase 4: Multi-agent orchestration depends on a battle-tested single-agent loop. Introducing agent handoffs on an unstable foundation compounds debugging difficulty.
- Phase 4 before Phase 5: Hardening a system whose feature set has not stabilized is wasteful. Observability is most valuable when the feature surface is fixed.
- Phase 6 last: Optional capability. No user-blocking dependency. Adds sentence-transformers which increases Docker image size significantly.

### Research Flags

Phases likely needing deeper research during planning:
- **Phase 2:** Exact SSE event schema from Go `llm.go` — needs Go code archaeology to extract every field name and type within each event's data payload. Guru-tag regex corpus needs extraction from real LLM outputs to validate port accuracy.
- **Phase 3:** Backend-go internal API surface — what endpoints already exist vs. which need to be created on the Go side. This directly affects Phase 3 scope and may require parallel Go work.
- **Phase 4:** Multi-agent orchestration turn management — OpenHands SDK paper covers this but GURU's phase pipeline has domain-specific constraints. Worth a focused research spike on agent handoff protocols before implementation.

Phases with standard patterns (skip research-phase):
- **Phase 1:** FastAPI + SSE + asyncpg is extremely well-documented. Standard patterns apply directly.
- **Phase 5:** structlog, uvicorn workers, FastAPI middleware are all well-documented. Standard hardening patterns.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | FastAPI + httpx + Pydantic v2 + asyncpg is industry-validated for this exact use case. Alternatives explicitly rejected with clear rationale. |
| Features | HIGH | Grounded in Go source code analysis (actual files reviewed). Table stakes derived from existing behavior, not speculation. |
| Architecture | HIGH | Patterns sourced from OpenHands SDK v1 paper and reference implementation. Simplified appropriately for GURU's scope. Anti-patterns explicitly documented with Go code evidence. |
| Pitfalls | HIGH | Most pitfalls derived from actual Go code analysis (specific functions named), not general warnings. SSE contract and regex porting risks are concrete and verifiable. |

**Overall confidence:** HIGH

### Gaps to Address

- **Internal backend-go API routes:** The architecture calls for `/internal/` prefixed endpoints on backend-go for service-to-service communication. Which of these already exist vs. need to be added to backend-go is unconfirmed. Must be validated before Phase 3 tool execution work begins.
- **Go SSE event schema completeness:** Research identified the event types (`user`, `assistant`, `status`, etc.) but the exact JSON field names within each event's `data` payload need Go code archaeology before Phase 2.
- **OpenRouter model availability and rate limits:** Model routing per agent role (Phase 4) assumes specific models are available on the GURU OpenRouter account tier. Should be validated before Phase 4 planning.
- **Session persistence strategy:** Go code uses fire-and-forget async persistence. Python should decide this explicitly — async persistence risks message loss on crash; sync persistence adds latency per turn. Decision needed in Phase 2.

## Sources

### Primary (HIGH confidence)
- Existing Go codebase: `backend-go/internal/services/llm.go` (1208 lines), `response_processor.go`, `tool_processor.go`, `context_loader.go` — source of truth for behavior, contracts, and edge cases
- [OpenHands Software Agent SDK Paper](https://arxiv.org/html/2511.03690v1) — architecture principles, event-sourced state, tool contracts, lessons from v1 migration
- [FastAPI official docs](https://fastapi.tiangolo.com/) — SSE streaming patterns, async middleware
- [httpx docs](https://www.python-httpx.org/) — async streaming, connection pooling

### Secondary (MEDIUM confidence)
- [OpenHands GitHub](https://github.com/OpenHands/OpenHands) — reference implementation patterns
- [OpenHands SDK Documentation](https://docs.openhands.dev/sdk) — V1 architecture overview
- [FastAPI SSE for LLM Streaming](https://medium.com/@2nick2patel2/fastapi-server-sent-events-for-llm-streaming-smooth-tokens-low-latency-1b211c94cff5) — SSE streaming patterns
- [Agent Service Toolkit](https://github.com/JoshuaC215/agent-service-toolkit) — FastAPI and agent reference
- PROJECT.md requirements list — stated requirements without implementation detail

### Tertiary (LOW confidence)
- [AIO Sandbox](https://github.com/agent-infra/sandbox) — Docker sandbox REST API patterns (useful reference but not directly applicable)
- [Docker Sandboxes](https://docs.docker.com/ai/sandboxes/) — Secure agent isolation patterns

---
*Research completed: 2026-03-18*
*Ready for roadmap: yes*
