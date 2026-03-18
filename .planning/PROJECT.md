# GURU AI Service (ai-python)

## What This Is

A dedicated Python AI service for the GURU platform — an AI-powered full-stack development tool where users create containerized applications via AI chat. The ai-python service handles all AI logic: chat/freetext, code generation, multi-agent orchestration, and knowledge retrieval. It replaces AI functionality currently embedded in the Go backend, enabling richer AI capabilities through the Python ecosystem while keeping the Go backend focused on container management, auth, and infrastructure.

## Core Value

Users can chat with an AI that understands their project context, generates working code across multiple files, auto-fixes build errors, and guides them through phased development — all streamed in real-time.

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] Chat/Freetext AI with streaming responses (SSE) and conversation memory
- [ ] Context-aware system prompt building (file tree, project contents, backend status, phase context, knowledge docs)
- [ ] Code generation via LLM with tool processing (`<guru-write>`, `<guru-exec>`, `<guru-phase-complete>` XML tags)
- [ ] Build error auto-recovery (detect compile failures, send back to AI for auto-fix)
- [ ] Multi-phase project development pipeline with auto-advance
- [ ] Knowledge base / RAG integration for domain-specific context
- [ ] Multi-agent orchestration (PM → Architect → Engineer pipeline, inspired by OpenHands patterns)
- [ ] OpenRouter SDK integration for LLM access (300+ models)
- [ ] HTTP API + WebSocket for communication with backend-go and frontend
- [ ] Code execution sandbox for safe agent operations (Docker-based, OpenHands-inspired)
- [ ] Conversation memory with context condensing for long sessions
- [ ] Chat session management with efficient resource usage
- [ ] Plugin/tool system for extensible agent capabilities (filesystem, git, MCP)

### Out of Scope

- Fine-tuning or running local models — OpenRouter handles all LLM access
- Direct frontend communication — ai-python talks to backend-go, backend-go proxies to frontend
- Container management, auth, file CRUD — stays in backend-go
- Replacing beguru-ai (separate org repo) — this is a fresh build for guru-next-fe repo only
- Mobile app support

## Context

### Current Architecture
The Go backend (`backend-go/`) currently handles all AI logic in `internal/services/llm.go` (~1200 lines). It calls OpenRouter API, builds context-aware prompts, processes tool calls from LLM responses, manages SSE streaming to frontend, handles build error recovery, and manages phase pipelines.

### Migration Strategy
AI logic migrates from Go to Python. The Go backend becomes a thin proxy/orchestrator for AI requests, forwarding to ai-python via HTTP/WebSocket. Existing frontend SSE patterns remain unchanged — backend-go relays streams from ai-python.

### Key Backend-Go AI Features to Migrate
1. **LLM Service** (`llm.go`): OpenRouter API calls, model selection, streaming
2. **Context Building**: System prompts with file tree, project contents, phase context, knowledge docs
3. **Response Processing** (`response_processor.go`): XML tag parsing (`<guru-write>`, `<guru-exec>`, etc.)
4. **Build Recovery**: Auto-retry when generated code fails to compile
5. **Phase Pipeline**: Multi-phase development with auto-advance
6. **Knowledge Base**: Document integration for RAG-style context
7. **Session Management**: In-memory chat sessions with LRU eviction

### Reference Architecture
OpenHands (open-source AI coding agent) provides patterns for:
- EventStream-driven agent communication
- LLM provider abstraction (LiteLLM pattern, but we use OpenRouter SDK)
- Docker sandbox for code execution
- Plugin architecture for tool extensibility
- Conversation memory with context condensing
- MCP (Model Context Protocol) integration

### Repo Structure (Target)
```
guru-next-fe/
├── frontend/       ← Next.js (existing)
├── backend-go/     ← Go backend (existing, will proxy AI requests)
├── ai-python/      ← Python AI service (new)
│   ├── src/
│   │   ├── agents/       ← Agent definitions and orchestration
│   │   ├── llm/          ← OpenRouter SDK wrapper, model management
│   │   ├── tools/        ← Tool/plugin system (file ops, git, exec)
│   │   ├── memory/       ← Conversation memory and condensing
│   │   ├── prompts/      ← System prompts and templates
│   │   ├── sandbox/      ← Docker-based code execution
│   │   ├── knowledge/    ← RAG, embeddings, document retrieval
│   │   ├── events/       ← Event stream backbone
│   │   └── api/          ← FastAPI routes + WebSocket handlers
│   ├── tests/
│   ├── pyproject.toml
│   └── Dockerfile
└── deploy.sh
```

## Constraints

- **Communication**: HTTP + WebSocket between backend-go ↔ ai-python (no gRPC)
- **LLM Provider**: OpenRouter SDK only (not LiteLLM) — already proven in current setup
- **Deployment**: Docker Compose with frontend, backend-go, and ai-python containers
- **Streaming**: Must maintain current SSE streaming UX — no degradation during migration
- **Compatibility**: Frontend should not need changes for migrated features — backend-go proxies transparently

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Python over Go for AI | Python ecosystem (LangChain, embeddings, agent frameworks) far richer than Go for AI | — Pending |
| OpenRouter SDK over LiteLLM | Already using OpenRouter, single gateway to 300+ models, simpler than multi-provider | — Pending |
| HTTP + WebSocket over gRPC | Simpler, Python-friendly, matches OpenHands pattern, easier debugging | — Pending |
| FastAPI as framework | Async-native, WebSocket support, Pydantic validation, industry standard for Python AI services | — Pending |
| EventStream pattern from OpenHands | Decoupled agent communication, natural streaming, easy to add subscribers | — Pending |
| Docker sandbox for code execution | Safe agent operations, isolate user code from AI service, proven by OpenHands | — Pending |
| Gradual migration | Migrate feature-by-feature from Go, keep frontend unchanged, backend-go proxies during transition | — Pending |

---
*Last updated: 2026-03-18 after initialization*
