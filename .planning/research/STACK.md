# Technology Stack

**Project:** ai-python (GURU AI Service)
**Researched:** 2026-03-18

## Recommended Stack

### Core Framework

| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| Python | 3.12+ | Runtime | Latest stable, best asyncio performance, typing enhancements |
| FastAPI | 0.115+ | HTTP/WebSocket framework | Async-native, SSE streaming, Pydantic validation, industry standard for Python AI services |
| Uvicorn | 0.30+ | ASGI server | Production-grade, multiple workers, graceful shutdown |
| Pydantic | 2.x | Data validation | Request/response models, agent configs, tool contracts. FastAPI-native |

### LLM Integration

| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| httpx | 0.27+ | Async HTTP client | OpenRouter streaming SSE, backend-go API calls. Async, connection pooling, timeout handling |
| tiktoken | 0.7+ | Token counting | Accurate token budgeting for context window management |

**Note on OpenRouter SDK:** The `openrouter-py` package exists but is thin. Use httpx with typed Pydantic wrappers around the OpenRouter chat completions API directly. The API is OpenAI-compatible, so the integration surface is small (one streaming endpoint). This avoids depending on a potentially immature SDK.

### Data & Persistence

| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| asyncpg | 0.29+ | PostgreSQL driver | Direct DB access for session/message persistence (shared DB with backend-go) |

### Infrastructure

| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| Docker | 24+ | Containerization | Existing deployment pattern |
| Docker Compose | 2.x | Local orchestration | Add ai-python alongside frontend and backend-go |

### Supporting Libraries

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| sse-starlette | 2.x | SSE streaming helper | Cleaner SSE responses than raw StreamingResponse |
| structlog | 24.x | Structured logging | Consistent JSON logging across components |
| python-dotenv | 1.x | Env config | Local development .env loading |
| pytest | 8.x | Testing | Unit and integration tests |
| pytest-asyncio | 0.24+ | Async test support | Testing async endpoints and agent loops |
| ruff | 0.5+ | Linting + formatting | Replaces black, isort, flake8 in one tool |

### Knowledge/RAG (Phase 4)

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| sentence-transformers | 3.x | Embeddings | RAG for knowledge base document retrieval |
| numpy | 2.x | Vector operations | Cosine similarity for retrieval |

## Alternatives Considered

| Category | Recommended | Alternative | Why Not |
|----------|-------------|-------------|---------|
| Framework | FastAPI | Flask, Django | Flask lacks async. Django too heavy for a microservice |
| LLM SDK | httpx + typed wrappers | LiteLLM, openai-python | Project constraint: OpenRouter only. LiteLLM adds abstraction over a single provider. openai-python works but couples to OpenAI SDK release cycles |
| Agent framework | Custom lightweight | LangChain, CrewAI | GURU has domain-specific tool contracts (guru-tags), custom streaming. Frameworks fight these patterns |
| HTTP client | httpx | aiohttp, requests | httpx has cleaner async API, HTTP/2, better typing. requests lacks async |
| Validation | Pydantic v2 | marshmallow, attrs | Pydantic is FastAPI-native, fastest, best IDE support |
| Task queue | asyncio tasks | Celery | Celery adds broker dependency. No long-running jobs that survive restarts |

## Installation

```toml
# pyproject.toml
[project]
name = "guru-ai"
version = "0.1.0"
requires-python = ">=3.12"
dependencies = [
    "fastapi>=0.115",
    "uvicorn[standard]>=0.30",
    "pydantic>=2.0",
    "httpx>=0.27",
    "sse-starlette>=2.0",
    "tiktoken>=0.7",
    "structlog>=24.0",
    "python-dotenv>=1.0",
    "asyncpg>=0.29",
]

[project.optional-dependencies]
rag = ["sentence-transformers>=3.0", "numpy>=2.0"]
dev = ["pytest>=8.0", "pytest-asyncio>=0.24", "ruff>=0.5"]
```

## Sources

- FastAPI official docs (https://fastapi.tiangolo.com/)
- OpenHands SDK uses FastAPI + Uvicorn for agent server
- httpx docs (https://www.python-httpx.org/)
- Existing backend-go code analysis for API contract requirements
