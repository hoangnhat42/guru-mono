# Phase 1: Project Scaffold & Infrastructure - Research

**Researched:** 2026-03-18
**Domain:** FastAPI project scaffolding, Docker Compose integration, structured logging, Pydantic validation
**Confidence:** HIGH

## Summary

Phase 1 creates the `ai-python/` service directory at the repository root, alongside the existing `frontend/` and `backend-go/` directories. The service is a FastAPI application running in Docker, integrated into the existing `docker-compose.yml`. The scope is deliberately minimal: a health check endpoint, Pydantic request/response validation, structured JSON logging via structlog, and fully async route handlers.

The existing infrastructure provides clear patterns to follow. The `docker-compose.yml` already orchestrates postgres, frontend, and backend services with health checks, environment variables, and inter-service networking on the default compose network. The `deploy.sh` script builds images locally on the remote server and uses `docker compose up -d`. The ai-python service must fit into both patterns seamlessly.

**Primary recommendation:** Use `python:3.13-slim` base image with multi-stage Docker build, FastAPI 0.115+ with uvicorn, pydantic-settings for configuration, and structlog for JSON logging. Keep the service minimal -- only health check, config, and logging infrastructure. No LLM, no agents, no SSE streaming yet.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| INFR-01 | AI service runs as Docker container alongside frontend and backend-go via docker-compose | Docker Compose integration pattern, Dockerfile multi-stage build, networking config |
| INFR-02 | AI service uses FastAPI with async/await throughout | FastAPI app factory pattern, async route handlers, uvicorn ASGI server |
| INFR-03 | AI service uses Pydantic v2 for request/response validation | Pydantic BaseModel for response schemas, automatic 422 on invalid payloads |
| INFR-04 | AI service includes health check endpoint for container orchestration | /health endpoint pattern, docker-compose healthcheck directive |
| INFR-05 | AI service logs structured JSON for observability | structlog configuration with JSONRenderer, uvicorn log override |
</phase_requirements>

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Python | 3.13 | Runtime | Latest stable, best asyncio perf, typing improvements |
| FastAPI | >=0.115,<1.0 | HTTP framework | Async-native, Pydantic validation built-in, industry standard |
| Uvicorn | >=0.34 | ASGI server | Production-grade, fast, graceful shutdown support |
| Pydantic | >=2.10,<3.0 | Data validation | FastAPI-native, v2 is significantly faster than v1 |
| pydantic-settings | >=2.6 | Configuration | BaseSettings reads env vars + .env files with validation |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| structlog | >=24.4 | Structured logging | All logging -- outputs JSON in production, colored console in dev |
| python-dotenv | >=1.0 | Env file loading | Local development .env loading (pydantic-settings uses it) |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| structlog | python-json-logger | structlog has better FastAPI integration, context binding via contextvars, and active maintenance |
| pydantic-settings | python-dotenv alone | pydantic-settings adds type validation and defaults; dotenv is just string loading |
| python:3.13-slim | python:3.13-alpine | Alpine uses musl libc which can break wheels; slim is larger (~150MB vs ~50MB) but more compatible |

**Installation:**

```toml
# pyproject.toml [project] dependencies
[project]
name = "guru-ai"
version = "0.1.0"
requires-python = ">=3.12"
dependencies = [
    "fastapi>=0.115,<1.0",
    "uvicorn[standard]>=0.34",
    "pydantic>=2.10,<3.0",
    "pydantic-settings>=2.6",
    "structlog>=24.4",
    "python-dotenv>=1.0",
]
```

## Architecture Patterns

### Recommended Project Structure (Phase 1 only)

```
ai-python/
├── src/
│   ├── __init__.py
│   ├── main.py              # FastAPI app factory, lifespan
│   ├── config.py            # Settings (pydantic-settings BaseSettings)
│   ├── logging.py           # structlog configuration
│   └── api/
│       ├── __init__.py
│       ├── routes.py         # Health check route
│       └── models.py         # Request/response Pydantic models
├── tests/                    # Empty for now, structure ready
│   └── __init__.py
├── pyproject.toml
├── Dockerfile
├── .env.example
└── .dockerignore
```

This is intentionally minimal. Later phases add `llm/`, `agents/`, `tools/`, `events/`, `memory/`, `prompts/`, `sandbox/`, `knowledge/`, and `clients/` packages.

### Pattern 1: App Factory with Lifespan

**What:** Use FastAPI's lifespan context manager for startup/shutdown, not deprecated `on_event` decorators.
**When:** Always. This is the modern FastAPI pattern.
**Example:**

```python
# src/main.py
from contextlib import asynccontextmanager
from fastapi import FastAPI
from src.config import get_settings
from src.logging import setup_logging

@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    setup_logging(json_logs=settings.json_logs, log_level=settings.log_level)
    # Startup: initialize shared resources here
    yield
    # Shutdown: cleanup here

def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="GURU AI Service",
        version=settings.version,
        lifespan=lifespan,
    )
    from src.api.routes import router
    app.include_router(router)
    return app

app = create_app()
```

### Pattern 2: Configuration via pydantic-settings

**What:** Use `BaseSettings` to read environment variables with type validation and defaults.
**When:** All configuration. Never read `os.environ` directly.
**Example:**

```python
# src/config.py
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Service identity
    service_name: str = "guru-ai"
    version: str = "0.1.0"
    debug: bool = False

    # Server
    host: str = "0.0.0.0"
    port: int = 8000

    # Logging
    log_level: str = "info"
    json_logs: bool = True  # False for local dev colored output

    # Backend-go connection (for later phases)
    backend_go_url: str = "http://guru-ai-be:9933"

@lru_cache
def get_settings() -> Settings:
    return Settings()
```

### Pattern 3: Structured JSON Logging with structlog

**What:** Configure structlog to output JSON in production and colored console in development. Override uvicorn's default loggers to use structlog.
**When:** All logging throughout the service.
**Example:**

```python
# src/logging.py
import logging
import structlog

def setup_logging(json_logs: bool = True, log_level: str = "info"):
    shared_processors = [
        structlog.contextvars.merge_contextvars,
        structlog.stdlib.add_logger_name,
        structlog.stdlib.add_log_level,
        structlog.processors.TimeStamper(fmt="iso"),
        structlog.processors.StackInfoRenderer(),
        structlog.processors.format_exc_info,
    ]

    if json_logs:
        renderer = structlog.processors.JSONRenderer()
    else:
        renderer = structlog.dev.ConsoleRenderer()

    structlog.configure(
        processors=[
            *shared_processors,
            structlog.stdlib.ProcessorFormatter.wrap_for_formatter,
        ],
        logger_factory=structlog.stdlib.LoggerFactory(),
        wrapper_class=structlog.stdlib.BoundLogger,
        cache_logger_on_first_use=True,
    )

    formatter = structlog.stdlib.ProcessorFormatter(
        processors=[
            structlog.stdlib.ProcessorFormatter.remove_processors_meta,
            renderer,
        ],
    )

    handler = logging.StreamHandler()
    handler.setFormatter(formatter)

    root = logging.getLogger()
    root.handlers.clear()
    root.addHandler(handler)
    root.setLevel(log_level.upper())

    # Override uvicorn loggers to use structlog
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        uv_logger = logging.getLogger(name)
        uv_logger.handlers.clear()
        uv_logger.addHandler(handler)
        uv_logger.propagate = False
```

### Pattern 4: Health Check Endpoint

**What:** A `/health` endpoint returning service status and version, used by Docker healthcheck.
**When:** Always available, even when other dependencies are down.
**Example:**

```python
# src/api/routes.py
from fastapi import APIRouter
from src.api.models import HealthResponse
from src.config import get_settings

router = APIRouter()

@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    settings = get_settings()
    return HealthResponse(
        status="ok",
        service=settings.service_name,
        version=settings.version,
    )
```

```python
# src/api/models.py
from pydantic import BaseModel

class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
```

### Anti-Patterns to Avoid

- **`on_event("startup")` decorator:** Deprecated in FastAPI. Use the `lifespan` context manager instead.
- **`os.environ.get()` for config:** Loses type safety, no validation, no defaults management. Use pydantic-settings.
- **`print()` for logging:** Not structured, not parseable, no levels. Use structlog.
- **Sync route handlers:** Even for simple endpoints like health check, use `async def` to avoid blocking the event loop. FastAPI runs sync functions in a thread pool which adds overhead.
- **Blocking calls in async functions:** Never use `time.sleep()`, `requests.get()`, or synchronous file I/O in async handlers. Use `asyncio.sleep()`, `httpx`, and `aiofiles`.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Environment config | Custom env parsing with os.environ | pydantic-settings BaseSettings | Type validation, .env support, nested config, defaults |
| Structured logging | Custom JSON formatter on stdlib logging | structlog | Context binding, processor pipeline, uvicorn integration |
| Request validation | Manual dict parsing / try-except | Pydantic BaseModel on FastAPI routes | Automatic 422 responses, OpenAPI schema generation |
| ASGI server | Custom asyncio server | Uvicorn | Production-tested, worker management, graceful shutdown |

## Common Pitfalls

### Pitfall 1: Docker Compose Networking Mismatch

**What goes wrong:** ai-python container cannot reach backend-go because service names or network configuration are wrong.
**Why it happens:** Docker Compose services communicate via service names on the default network. If the ai-python service uses `localhost` or a hardcoded IP instead of the compose service name, connections fail.
**How to avoid:** Use compose service names in environment variables (`http://backend:9933` not `http://localhost:9933`). Verify all services are on the same compose network (the default network is automatic).
**Warning signs:** Connection refused errors in ai-python logs when trying to reach backend-go.

### Pitfall 2: Uvicorn Logging Override

**What goes wrong:** Structured JSON logs work for application code but uvicorn access/error logs still output plain text.
**Why it happens:** Uvicorn has its own logger configuration that runs before app startup. If you only configure structlog in the app lifespan, uvicorn's loggers are already initialized with default formatters.
**How to avoid:** Override uvicorn loggers explicitly in the `setup_logging` function (shown in Pattern 3 above). Set `--log-config` to disable uvicorn's default config, or use `log_config=None` in uvicorn programmatic startup.
**Warning signs:** Mixed log formats in `docker-compose logs` output.

### Pitfall 3: Missing `__init__.py` Files

**What goes wrong:** Python imports fail with `ModuleNotFoundError` inside Docker container even though they work locally.
**Why it happens:** Modern Python tooling sometimes doesn't require `__init__.py` but explicit package markers are still needed for reliable imports, especially in Docker builds where the working directory and PYTHONPATH differ from local development.
**How to avoid:** Always create `__init__.py` in every package directory. Keep them empty unless they export public API.
**Warning signs:** ImportError only in Docker, works locally.

### Pitfall 4: Docker HEALTHCHECK vs Compose healthcheck

**What goes wrong:** Health check is configured in Dockerfile but compose overrides it, or vice versa, leading to confusion about which check runs.
**Why it happens:** Both Dockerfile `HEALTHCHECK` instruction and compose `healthcheck:` directive exist. Compose healthcheck overrides the Dockerfile one.
**How to avoid:** Define the healthcheck in `docker-compose.yml` only (consistent with existing postgres and potential backend patterns). Keep the Dockerfile clean.
**Warning signs:** Container shows as "unhealthy" in `docker ps` despite the endpoint returning 200.

### Pitfall 5: Port Conflicts

**What goes wrong:** ai-python fails to start because port 8000 is already mapped on the host.
**Why it happens:** Default FastAPI/uvicorn port 8000 might conflict with other services.
**How to avoid:** Use a distinctive port (e.g., 8100) for host mapping. Internal container port can remain 8000. Define in docker-compose: `ports: "8100:8000"`.
**Warning signs:** `docker compose up` shows "port already in use" error.

## Code Examples

### Docker Compose Service Definition

```yaml
# Addition to existing docker-compose.yml
  ai-python:
    image: guru-ai-py:${TAG:-latest}
    container_name: guru-ai-py
    restart: always
    ports:
      - "8100:8000"
    environment:
      - LOG_LEVEL=${LOG_LEVEL:-info}
      - JSON_LOGS=true
      - BACKEND_GO_URL=http://backend:9933
      - DEBUG=false
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8000/health"]
      interval: 10s
      timeout: 5s
      retries: 3
      start_period: 10s
    depends_on:
      - backend
```

### Multi-Stage Dockerfile

```dockerfile
# Stage 1: Build dependencies
FROM python:3.13-slim AS builder
WORKDIR /build
COPY pyproject.toml ./
RUN pip install --no-cache-dir --prefix=/install .

# Stage 2: Runtime
FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /install /usr/local
COPY src/ ./src/
EXPOSE 8000
CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8000", "--log-level", "info"]
```

Key points:
- `curl` is installed for the Docker healthcheck command
- Multi-stage build keeps the image small (no build tools in runtime)
- `python:3.13-slim` is ~150MB base, production-safe

### Deploy Script Integration

The existing `deploy.sh` compresses `./frontend`, `./backend-go`, and `./docker-compose.yml`. It must also include `./ai-python`:

```bash
# In deploy.sh tar command, add ./ai-python
COPYFILE_DISABLE=1 tar --exclude='node_modules' \
    --exclude='.next' \
    --exclude='dist' \
    --exclude='.git' \
    --exclude='temp' \
    --exclude='.DS_Store' \
    --exclude='._*' \
    --exclude='__pycache__' \
    --exclude='.venv' \
    -czf "$ARCHIVE_PATH" \
    ./frontend \
    ./backend-go \
    ./ai-python \
    ./docker-compose.yml
```

And add a build step:

```bash
# Build ai-python
if [ "$DEPLOY_AI_PYTHON" = "true" ]; then
    echo "[Remote] Building AI Python service..."
    docker build -t guru-ai-py:latest ./ai-python
fi
```

### Uvicorn Entrypoint for Development

```bash
# Local development (from ai-python/ directory)
uvicorn src.main:app --reload --host 0.0.0.0 --port 8000 --log-level debug
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `on_event("startup")` | `lifespan` context manager | FastAPI 0.109+ (2024) | Old approach deprecated, new is cleaner |
| Pydantic v1 BaseSettings | pydantic-settings v2 (separate package) | Pydantic v2 (2023) | BaseSettings moved to `pydantic-settings` package |
| `logging.basicConfig` | structlog with processors | structlog 21+ | Structured JSON, context binding, processor pipeline |
| Alpine Docker images | Slim Docker images | 2024 consensus | Alpine musl breaks Python wheels, slim is safer |

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | pytest 8.x + pytest-asyncio 0.24+ |
| Config file | None -- Wave 0 gap |
| Quick run command | `cd ai-python && python -m pytest tests/ -x -q` |
| Full suite command | `cd ai-python && python -m pytest tests/ -v` |

### Phase Requirements to Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| INFR-01 | Docker container starts and joins compose network | smoke (manual) | `docker compose up ai-python -d && docker compose ps` | N/A manual |
| INFR-02 | All route handlers are async | unit | `pytest tests/test_routes.py::test_handlers_are_async -x` | No -- Wave 0 |
| INFR-03 | Invalid payloads return 422 | unit | `pytest tests/test_routes.py::test_invalid_payload_422 -x` | No -- Wave 0 |
| INFR-04 | GET /health returns 200 with status and version | unit | `pytest tests/test_routes.py::test_health_check -x` | No -- Wave 0 |
| INFR-05 | Logs are structured JSON | unit | `pytest tests/test_logging.py::test_json_output -x` | No -- Wave 0 |

### Sampling Rate

- **Per task commit:** `cd ai-python && python -m pytest tests/ -x -q`
- **Per wave merge:** `cd ai-python && python -m pytest tests/ -v`
- **Phase gate:** Full suite green + `docker compose up` smoke test

### Wave 0 Gaps

- [ ] `ai-python/tests/__init__.py` -- package marker
- [ ] `ai-python/tests/conftest.py` -- shared fixtures (FastAPI TestClient)
- [ ] `ai-python/tests/test_routes.py` -- covers INFR-02, INFR-03, INFR-04
- [ ] `ai-python/tests/test_logging.py` -- covers INFR-05
- [ ] `ai-python/pyproject.toml` -- needs `[project.optional-dependencies] dev` with pytest, pytest-asyncio, httpx (for TestClient)

## Open Questions

1. **ai-python port mapping**
   - What we know: Existing services use 3399 (frontend) and 9933 (backend-go)
   - What's unclear: Whether the user has a preferred external port for ai-python
   - Recommendation: Use 8100:8000 (external:internal), easily changed later

2. **Deploy script flag for ai-python**
   - What we know: deploy.sh supports `--backend` and `--frontend` flags
   - What's unclear: Whether to add `--ai-python` flag now or defer
   - Recommendation: Add `--ai-python` flag and include in `--all` default behavior

3. **Python package manager**
   - What we know: pyproject.toml is the standard; pip, uv, and poetry are options
   - What's unclear: User preference for package manager
   - Recommendation: Use pip with pyproject.toml for simplicity. Can migrate to uv later if speed becomes an issue.

## Sources

### Primary (HIGH confidence)

- [FastAPI official docs](https://fastapi.tiangolo.com/) -- lifespan, settings, request validation
- [Pydantic Settings docs](https://docs.pydantic.dev/latest/concepts/pydantic_settings/) -- BaseSettings configuration
- [structlog docs](https://www.structlog.org/) -- JSON logging, processor pipeline
- Existing `docker-compose.yml` in repository -- networking, service patterns, health checks
- Existing `deploy.sh` in repository -- build and deployment workflow
- Existing `backend-go/Dockerfile` -- multi-stage build pattern reference

### Secondary (MEDIUM confidence)

- [FastAPI Docker best practices (BetterStack)](https://betterstack.com/community/guides/scaling-python/fastapi-docker-best-practices/) -- Dockerfile patterns
- [Python Docker base images (pythonspeed.com)](https://pythonspeed.com/articles/base-image-python-docker-images/) -- slim vs alpine recommendation
- [structlog + FastAPI integration guide (wazaari.dev)](https://wazaari.dev/blog/fastapi-structlog-integration) -- uvicorn log override
- [FastAPI healthcheck discussion (GitHub)](https://github.com/fastapi/fastapi/discussions/8520) -- Docker healthcheck patterns

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- all libraries are well-established, versions verified against PyPI
- Architecture: HIGH -- patterns derived from existing codebase (docker-compose, deploy.sh) and official FastAPI docs
- Pitfalls: HIGH -- common issues documented across multiple sources and verified against existing infrastructure

**Research date:** 2026-03-18
**Valid until:** 2026-04-18 (stable domain, 30-day validity)
