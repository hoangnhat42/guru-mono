# Phase 9: Sandbox & Knowledge Base - Context

**Gathered:** 2026-03-18
**Status:** Ready for planning

<domain>
## Phase Boundary

Agent code runs in isolated Docker sandboxes, and domain knowledge enhances AI responses via keyword matching and embedding search. Agent decisions and learned patterns persist across sessions. This phase delivers TOOL-05, KNOW-01, KNOW-02, and KNOW-03.

</domain>

<decisions>
## Implementation Decisions

### Sandbox execution model
- Dedicated ephemeral container per execution — fully isolated from user's project container
- Fixed resource limits: 30-second timeout, 256MB memory, no network access
- Output capture: stdout + stderr separately + exit code, truncated at 10KB per stream
- Read-only input mount for code files — agent cannot write to disk inside sandbox
- Container created on demand, destroyed after execution completes
- Implement as a new ToolPlugin (SandboxPlugin) following the existing plugin ABC pattern

### Knowledge doc storage & retrieval
- PostgreSQL with pgvector extension for storing docs + embeddings together
- Embedding model: OpenAI text-embedding-3-small (1536 dimensions) via OpenRouter
- REST API endpoints for knowledge doc CRUD (create/update/delete)
- Docs chunked and embedded on ingest via the API
- Retrieval: top 3 most similar chunks per query, similarity threshold > 0.7
- Results injected as a dedicated section in the system prompt (ContextBuilder already has knowledge_base slot)

### Agent memory persistence
- Persist: tech stack preferences, recurring error patterns, successful code patterns, project conventions
- Storage: PostgreSQL table keyed by (container_id, category) — uses existing asyncpg pool
- Injection: dedicated "--- AGENT MEMORY ---" section in system prompt, assembled by ContextBuilder
- Retention: max 20 entries per container, oldest evicted (LRU)
- No separate service — same DB as chat sessions

### Keyword matching evolution
- Enhance existing InstructionLoader to support dynamic triggers from DB alongside hardcoded Go-parity maps
- DB-backed custom triggers with 60-second cache refresh — admin can add/remove without redeploy
- Keyword-matched docs inject content directly into system prompt (deterministic, guaranteed inclusion)
- Size limits: max 4KB per doc, max 3 keyword-matched docs per request
- Backward compatible — existing EXAMPLE_TRIGGERS and CONTEXT_TRIGGERS continue to work unchanged

### Claude's Discretion
- Docker image selection for sandbox containers (e.g., python:3.12-slim, node:20-slim)
- Exact chunking strategy for knowledge docs (size, overlap)
- Agent memory extraction logic (how to detect patterns worth persisting from conversations)
- DB migration strategy for pgvector extension and new tables
- Exact error handling for sandbox container failures (Docker daemon errors, OOM kills)

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Sandbox
- `ai-python/src/tools/plugin.py` — ToolPlugin ABC that SandboxPlugin must implement
- `ai-python/src/tools/plugins/exec.py` — Existing exec plugin pattern to follow
- `ai-python/src/tools/registry.py` — Plugin registration system

### Knowledge & Prompts
- `ai-python/src/prompts/instruction_loader.py` — Existing keyword matching to enhance (KNOW-01)
- `ai-python/src/prompts/context_builder.py` — System prompt assembly including knowledge_base slot
- `ai-python/src/prompts/constants.py` — Prompt constants

### Memory & Storage
- `ai-python/src/memory/store.py` — Existing MessageStore pattern for DB persistence
- `ai-python/src/memory/types.py` — ChatSession/ChatMessage dataclass patterns
- `ai-python/src/memory/session.py` — SessionManager with cache and DB persistence
- `ai-python/src/db/` — Database connection pool setup

### Agent System
- `ai-python/src/agents/orchestrator.py` — Agent orchestrator that will use sandbox + knowledge
- `ai-python/src/agents/config.py` — Agent configuration with tool assignments

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `ToolPlugin` ABC (`tools/plugin.py`): SandboxPlugin follows same interface — `name`, `description`, `execute(params, context) -> ToolResult`
- `MessageStore` (`memory/store.py`): Pattern for asyncpg-based CRUD with fire-and-forget safety
- `InstructionLoader` (`prompts/instruction_loader.py`): Keyword matching engine to extend with DB-backed triggers
- `ContextBuilder._build_knowledge_base_string()`: Already has knowledge base section in prompt assembly

### Established Patterns
- Stdlib dataclasses for internal types (not Pydantic) — Phase 5/6 decisions
- asyncpg pool for all DB access — shared across MessageStore, SessionManager
- structlog for structured logging throughout
- ToolPlugin receives ToolExecutor via dependency injection (not global state)

### Integration Points
- `ContextBuilder.build()` — needs new sections for agent memory and enhanced knowledge
- `InstructionLoader` — needs DB-backed trigger loading alongside static maps
- `ToolRegistry` — SandboxPlugin registers here for agent access
- `pipeline/` — Pipeline needs to pass knowledge + memory context through to ContextBuilder
- Docker daemon — sandbox needs Docker SDK (docker-py) for container lifecycle

</code_context>

<specifics>
## Specific Ideas

No specific requirements — open to standard approaches

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope

</deferred>

---

*Phase: 09-sandbox-knowledge-base*
*Context gathered: 2026-03-18*
