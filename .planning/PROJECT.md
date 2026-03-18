# GURU AI Service (ai-python)

## What This Is

A dedicated Python AI service for the GURU platform — an AI-powered full-stack development tool where users create containerized applications via AI chat. The ai-python service handles all AI logic: chat/freetext, code generation, multi-agent orchestration, knowledge retrieval, and sandboxed code execution. It replaces AI functionality previously embedded in the Go backend, enabling richer AI capabilities through the Python ecosystem while keeping the Go backend focused on container management, auth, and infrastructure.

## Core Value

Users can chat with an AI that understands their project context, generates working code across multiple files, auto-fixes build errors, and guides them through phased development — all streamed in real-time.

## Requirements

### Validated

- ✓ Chat/Freetext AI with streaming responses (SSE) and conversation memory — v1.0
- ✓ Context-aware system prompt building (file tree, project contents, backend status, phase context, knowledge docs) — v1.0
- ✓ Code generation via LLM with tool processing (guru-write, guru-exec, guru-phase-complete XML tags) — v1.0
- ✓ Build error auto-recovery (detect compile failures, send back to AI for auto-fix) — v1.0
- ✓ Multi-phase project development pipeline with auto-advance — v1.0
- ✓ Knowledge base / RAG integration for domain-specific context — v1.0
- ✓ Multi-agent orchestration (PM → Architect → Engineer pipeline) — v1.0
- ✓ OpenRouter SDK integration for LLM access (300+ models) — v1.0
- ✓ HTTP API + WebSocket for communication with backend-go — v1.0
- ✓ Code execution sandbox for safe agent operations (Docker-based) — v1.0
- ✓ Conversation memory with context condensing for long sessions — v1.0
- ✓ Chat session management with LRU eviction and DB persistence — v1.0
- ✓ Plugin/tool system for extensible agent capabilities (filesystem, exec, sandbox) — v1.0

### Active

(None yet — define for next milestone)

### Out of Scope

- Fine-tuning or running local models — OpenRouter handles all LLM access
- Direct frontend communication — ai-python talks to backend-go, backend-go proxies to frontend
- Container management, auth, file CRUD — stays in backend-go
- Replacing beguru-ai (separate org repo) — this is a fresh build for guru-next-fe repo only
- Mobile app support

## Context

### Current State (v1.0 shipped)

Shipped v1.0 with 56 Python modules (4,368 LOC source + 5,335 LOC tests).

Tech stack: FastAPI, httpx, asyncpg, Pydantic v2, structlog, tenacity, pgvector, docker-py.

Architecture: FastAPI service in Docker Compose alongside frontend (Next.js) and backend-go. Backend-go proxies AI requests to ai-python via HTTP/WebSocket. SSE streaming matches Go implementation exactly — zero frontend changes required.

### Repo Structure
```
guru-next-fe/
├── frontend/       ← Next.js (existing)
├── backend-go/     ← Go backend (proxies AI requests to ai-python)
├── ai-python/      ← Python AI service (v1.0 complete)
│   ├── src/
│   │   ├── agents/       ← Agent orchestration (PM → Architect → Engineer)
│   │   ├── api/          ← FastAPI routes + WebSocket handlers
│   │   ├── clients/      ← Backend-go HTTP client
│   │   ├── db/           ← Database pool management
│   │   ├── events/       ← Event bus for SSE streaming
│   │   ├── knowledge/    ← RAG, embeddings, agent memory, keyword triggers
│   │   ├── llm/          ← OpenRouter client with retry and streaming
│   │   ├── memory/       ← Session management and conversation condensing
│   │   ├── pipeline/     ← Chat pipeline with tool execution and recovery
│   │   ├── prompts/      ← Context builder and instruction loader
│   │   ├── recovery/     ← Build error auto-recovery
│   │   └── tools/        ← Tool executor and plugin system
│   ├── tests/
│   ├── pyproject.toml
│   └── Dockerfile
└── deploy.sh
```

## Constraints

- **Communication**: HTTP + WebSocket between backend-go ↔ ai-python (no gRPC)
- **LLM Provider**: OpenRouter SDK only (not LiteLLM) — single gateway to 300+ models
- **Deployment**: Docker Compose with frontend, backend-go, and ai-python containers
- **Streaming**: SSE streaming must match Go implementation exactly — frontend zero changes
- **Compatibility**: Backend-go proxies transparently — frontend unchanged

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Python over Go for AI | Python ecosystem far richer for AI (embeddings, agents, RAG) | ✓ Good — enabled multi-agent, RAG, sandbox in v1.0 |
| OpenRouter SDK over LiteLLM | Already using OpenRouter, single gateway, simpler | ✓ Good — per-agent model routing works well |
| HTTP + WebSocket over gRPC | Simpler, Python-friendly, easier debugging | ✓ Good — clean integration |
| FastAPI as framework | Async-native, WebSocket support, Pydantic validation | ✓ Good — excellent fit |
| EventStream pattern (asyncio.Queue) | Decoupled streaming, None sentinel for clean termination | ✓ Good — reliable SSE |
| Docker sandbox for code execution | Isolated agent ops, resource limits, ephemeral containers | ✓ Good — secure execution |
| Gradual migration (feature-by-feature) | Keep frontend unchanged, backend-go proxies during transition | ✓ Good — zero frontend changes |
| Stdlib dataclasses for internal types | Lighter than Pydantic for non-API types | ✓ Good — clean separation |
| pgvector for embeddings | Single DB, no new infrastructure, PostgreSQL native | ✓ Good — simple deployment |
| asyncpg with connection pool | Shared pool for sessions, knowledge, and agent memory | ✓ Good — efficient resource use |

---
*Last updated: 2026-03-18 after v1.0 milestone*
