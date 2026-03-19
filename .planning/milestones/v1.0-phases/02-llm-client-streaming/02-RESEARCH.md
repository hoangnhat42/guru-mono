# Phase 2: LLM Client & Streaming - Research

**Researched:** 2026-03-18
**Domain:** OpenRouter LLM streaming via httpx, SSE event emission via FastAPI
**Confidence:** HIGH

## Summary

Phase 2 builds the core LLM client that calls OpenRouter's chat completions API with streaming, and exposes the response as SSE events from the FastAPI service. The existing Go implementation in `backend-go/internal/services/llm.go` provides the exact streaming contract, SSE event shapes, and retry patterns to replicate.

The OpenRouter API is fully OpenAI-compatible: POST to `/chat/completions` with `stream: true`, receive SSE `data:` lines containing JSON chunks with `choices[].delta.content`. The stream ends with `data: [DONE]`. The Go code parses this with a line scanner; the Python equivalent uses httpx async streaming with line-by-line iteration.

**Primary recommendation:** Use httpx with manual SSE line parsing (matching Go's `bufio.Scanner` approach) for the OpenRouter client, and sse-starlette for emitting SSE events to downstream consumers. Add tenacity for retry with exponential backoff on rate limits and connection errors.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| LLM-05 | AI service calls OpenRouter API via httpx with automatic retry on rate limits and connection errors | httpx async streaming + tenacity retry decorator with exponential backoff; OpenRouter returns 429 for rate limits, 502/503 for transient errors |
| STRM-01 | AI service streams LLM responses token-by-token via SSE to backend-go | sse-starlette EventSourceResponse yields `StreamEvent` JSON objects matching Go's `{type, data}` contract; tokens arrive as `type: "assistant"` events |
| STRM-02 | AI service emits status events during processing ("analyzing", "planning", "generating", "ready") | Status events use `type: "status"` with `data: {status, message}` -- exact field names from Go implementation documented below |
</phase_requirements>

## Standard Stack

### Core (Phase 2 additions)

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| httpx | 0.28.1 | Async HTTP client for OpenRouter API | Async streaming support, connection pooling, timeout handling. Already in dev deps |
| sse-starlette | 3.2.0 | SSE response helper for FastAPI | W3C-compliant SSE, handles connection lifecycle, integrates with Starlette/FastAPI natively |
| tenacity | 9.1.4 | Retry with backoff | Industry standard for Python retry logic. Async-native, decorator API, configurable wait/stop strategies |
| httpx-sse | 0.4.3 | SSE client-side parsing | Parses OpenRouter's SSE stream into typed ServerSentEvent objects. Handles keepalives, comments, multi-line data |

### Already Installed (from Phase 1)

| Library | Version | Purpose |
|---------|---------|---------|
| fastapi | >=0.115 | HTTP framework |
| pydantic | >=2.10 | Request/response models |
| pydantic-settings | >=2.6 | Settings from env vars |
| structlog | >=24.4 | Structured logging |
| uvicorn | >=0.34 | ASGI server |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| httpx-sse | Manual line parsing | httpx-sse handles edge cases (multi-line data, BOM, retry fields). Manual parsing is simpler but misses edge cases. **Recommendation: use httpx-sse** for correctness, fall back to manual if issues arise |
| tenacity | Custom retry loop | tenacity is battle-tested, handles async, jitter, backoff curves. Custom loop would miss edge cases |
| sse-starlette | Raw StreamingResponse | sse-starlette handles keep-alive, proper SSE formatting, disconnect detection. Raw streaming requires manual SSE formatting |

### Installation

Add to `pyproject.toml` dependencies:
```toml
dependencies = [
    # ... existing ...
    "httpx>=0.28",
    "sse-starlette>=3.2",
    "tenacity>=9.1",
    "httpx-sse>=0.4",
]
```

Note: httpx is currently only in `[project.optional-dependencies] dev`. It must be moved to main `dependencies` since it is a runtime requirement for calling OpenRouter.

## Architecture Patterns

### Recommended Project Structure (Phase 2 additions)

```
ai-python/src/
  llm/
    __init__.py
    client.py           # OpenRouterClient class -- httpx streaming + retry
    models.py           # Pydantic models for OpenRouter request/response
    streaming.py        # SSE stream parser -- processes OpenRouter SSE into domain events
  events/
    __init__.py
    types.py            # StreamEvent, EventType enum
    bus.py              # ConversationEventBus (async queue per conversation)
  api/
    routes.py           # Add POST /api/chat/stream endpoint (SSE)
    models.py           # Add ChatRequest, StreamEvent response models
  config.py             # Add OpenRouter settings (api_key, base_url, model, temperature)
```

### Pattern 1: OpenRouter Streaming Client

**What:** An async client that calls OpenRouter's `/chat/completions` endpoint with `stream: true`, parses SSE chunks, and yields token strings.

**When to use:** Every LLM call in the service.

**Key details from Go implementation (lines 630-725 of llm.go):**
- URL: `{base_url}/chat/completions` (base_url default: `https://openrouter.ai/api/v1`)
- Headers: `Content-Type: application/json`, `Authorization: Bearer {api_key}`, `Accept: text/event-stream`
- Request body: `{model, messages: [{role, content}], stream: true, temperature}`
- Response: SSE stream of `data: {json}` lines
- Each JSON chunk: `{choices: [{delta: {content: "..."}, finish_reason: null|"stop"}]}`
- Stream ends with `data: [DONE]`
- Skip empty lines and lines starting with `:` (keepalive comments)
- Timeout: 600 seconds (Go's `LLMTimeout`)

```python
import httpx
import json
import structlog
from collections.abc import AsyncIterator
from httpx_sse import aconnect_sse
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_type

logger = structlog.get_logger()

class OpenRouterClient:
    def __init__(self, api_key: str, base_url: str, model: str, temperature: float):
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.temperature = temperature
        self._client = httpx.AsyncClient(timeout=httpx.Timeout(600.0, connect=30.0))

    async def close(self):
        await self._client.aclose()

    @retry(
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=1, min=1, max=30),
        retry=retry_if_exception_type((httpx.ConnectError, httpx.ReadTimeout, RateLimitError)),
        before_sleep=lambda retry_state: logger.warning(
            "retrying_openrouter",
            attempt=retry_state.attempt_number,
            wait=retry_state.next_action.sleep,
        ),
    )
    async def stream_chat(
        self, messages: list[dict[str, str]]
    ) -> AsyncIterator[str]:
        """Stream token chunks from OpenRouter. Yields content strings."""
        url = f"{self.base_url}/chat/completions"
        payload = {
            "model": self.model,
            "messages": messages,
            "stream": True,
            "temperature": self.temperature,
        }
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            "Accept": "text/event-stream",
        }

        async with self._client.stream(
            "POST", url, json=payload, headers=headers
        ) as response:
            if response.status_code == 429:
                raise RateLimitError(f"Rate limited: {response.status_code}")
            if response.status_code != 200:
                body = await response.aread()
                raise OpenRouterError(
                    f"OpenRouter API error ({response.status_code}): {body.decode()}"
                )

            async for line in response.aiter_lines():
                if not line or line.startswith(":"):
                    continue
                if not line.startswith("data: "):
                    continue
                data = line[len("data: "):].strip()
                if data == "[DONE]":
                    break
                try:
                    chunk = json.loads(data)
                    for choice in chunk.get("choices", []):
                        content = choice.get("delta", {}).get("content", "")
                        if content:
                            yield content
                except json.JSONDecodeError:
                    logger.warning("invalid_sse_chunk", data=data[:100])
                    continue
```

### Pattern 2: SSE Event Contract (from Go implementation)

**What:** The exact SSE event shapes that backend-go emits to the frontend. Phase 2's ai-python service must produce identical shapes.

**CRITICAL -- Exact event type/data contract from Go code and frontend consumption:**

```python
from pydantic import BaseModel
from typing import Any

class StreamEvent(BaseModel):
    type: str   # "user" | "assistant" | "status" | "exec_output" | "phase_update" | "done" | "error"
    data: Any

# Status event data shapes:
# {"status": "analyzing", "message": "Analyzing your request..."}
# {"status": "planning", "message": "AI is planning..."}           # Emitted on first token
# {"status": "generating_frontend", "message": "Writing frontend code..."}
# {"status": "generating_backend", "message": "Writing backend code..."}
# {"status": "generating_db", "message": "Setting up database..."}
# {"status": "building", "message": "Running build commands..."}
# {"status": "building", "message": "Verifying build..."}
# {"status": "fixing_errors", "message": "Build failed, auto-fixing (attempt N/2)..."}
# {"status": "ready", "message": "Application is ready!"}

# Assistant event:
# {"content": "token text here"}

# User event:
# {"id": "uuid", "content": "user message", "attachments": [...]}

# Done event:
# {"id": "uuid", "hasCommands": true/false, "commands": 3}

# Error event:
# {"error": "error message string"}

# Exec output event (future phases):
# {"command": "...", "scope": "...", "output": "...", "exitCode": 0, "success": true}

# Phase update event (future phases):
# {"action": "plan_created"|"phase_completed"|"phase_ready", "key": "...", "summary": "..."}
```

**For Phase 2 specifically**, only these events are needed:
1. `status` with `analyzing` -- before LLM call
2. `status` with `planning` -- on first token received
3. `assistant` with `content` -- each token chunk
4. `status` with `ready` -- after stream completes
5. `done` with `id`, `hasCommands: false`, `commands: 0` -- stream end marker
6. `error` with `error` -- on failure

### Pattern 3: SSE Response Endpoint

**What:** FastAPI endpoint that returns an SSE stream using sse-starlette.

```python
from fastapi import APIRouter, Request
from sse_starlette.sse import EventSourceResponse
import json
import asyncio

router = APIRouter()

@router.post("/api/chat/stream")
async def chat_stream(request: Request, body: ChatRequest):
    async def event_generator():
        # Check for client disconnect periodically
        bus = ConversationEventBus()
        task = asyncio.create_task(run_chat_pipeline(body, bus))

        try:
            async for event in bus.stream():
                if await request.is_disconnected():
                    task.cancel()
                    break
                yield {
                    "data": json.dumps(event),
                }
        except asyncio.CancelledError:
            task.cancel()
        finally:
            if not task.done():
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass

    return EventSourceResponse(event_generator())
```

### Pattern 4: Conversation Event Bus

**What:** Per-conversation async queue that decouples the LLM streaming pipeline from SSE transport.

```python
import asyncio
from typing import Any

class ConversationEventBus:
    def __init__(self):
        self._queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()

    async def emit(self, event_type: str, data: dict[str, Any]):
        await self._queue.put({"type": event_type, "data": data})

    async def emit_done(self, data: dict[str, Any]):
        await self._queue.put({"type": "done", "data": data})
        await self._queue.put(None)  # Sentinel to stop iteration

    async def emit_error(self, error: str):
        await self._queue.put({"type": "error", "data": {"error": error}})
        await self._queue.put(None)

    async def stream(self):
        while True:
            event = await self._queue.get()
            if event is None:
                break
            yield event
```

### Anti-Patterns to Avoid

- **Do NOT use `openai` Python SDK:** The project explicitly chose httpx + typed wrappers (STACK.md). OpenRouter is OpenAI-compatible but wrapping in the SDK adds unnecessary dependency.
- **Do NOT parse guru-tags during streaming:** Buffer the full response, parse after stream completes. Streaming tokens are for display; parsing is post-processing (Phase 5 scope).
- **Do NOT use synchronous httpx calls:** All HTTP to OpenRouter must use `async with client.stream()`. A sync call blocks the entire event loop (Pitfall 2 from PITFALLS.md).
- **Do NOT retry on all HTTP errors:** Only retry on 429 (rate limit), 502, 503 (transient). Do NOT retry on 400 (bad request), 401 (auth), 404.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Retry with backoff | Custom retry loop with sleep | tenacity `@retry` decorator | Handles jitter, exponential backoff, async, configurable stop conditions. Edge cases in manual implementation (overlapping retries, timer drift) |
| SSE response formatting | Manual `f"data: {json}\n\n"` in StreamingResponse | sse-starlette `EventSourceResponse` | Handles keepalive, proper event formatting, disconnect detection, W3C compliance |
| SSE client parsing | Manual line splitting on OpenRouter response | httpx-sse `aconnect_sse` or manual `aiter_lines()` | httpx-sse handles multi-line data fields, BOM, retry fields. However, for OpenRouter's simple format, manual parsing (Pattern 1 above) is also acceptable |

**Key insight:** The retry logic is the most important "don't hand-roll" item. OpenRouter rate limits are bursty and unpredictable; tenacity's exponential backoff with jitter is the correct response.

## Common Pitfalls

### Pitfall 1: Blocking the Event Loop with Synchronous Calls

**What goes wrong:** Using `httpx.Client` (sync) instead of `httpx.AsyncClient` (async) for OpenRouter calls. One LLM request blocks ALL concurrent streams.
**Why it happens:** Easy to forget `async` when copying from examples.
**How to avoid:** Use `httpx.AsyncClient` exclusively. The client should be created once in lifespan and shared. Use `async with client.stream()` for streaming.
**Warning signs:** All SSE streams freeze when one LLM call is in progress.

### Pitfall 2: Resource Leaks on Client Disconnect

**What goes wrong:** Client disconnects mid-stream but the LLM streaming continues. httpx connection stays open, OpenRouter keeps sending tokens, memory grows.
**Why it happens:** No disconnect detection in the event generator.
**How to avoid:** Check `request.is_disconnected()` in the event generator. Cancel the pipeline task on disconnect. Use `try/finally` to ensure httpx stream is closed. The Go code handles this with `clientGone := c.Request.Context().Done()` (chat.go line 87).
**Warning signs:** Growing memory usage, OpenRouter billing for tokens nobody reads.

### Pitfall 3: Missing Keepalive Comments

**What goes wrong:** Nginx or reverse proxy times out the SSE connection because no data flows during LLM "thinking" time (can be 5-30 seconds before first token).
**Why it happens:** The SSE spec allows comment lines (`: keepalive\n\n`) to keep connections alive. Without them, proxies with default 60s timeouts may close the connection.
**How to avoid:** sse-starlette has built-in ping support. Configure `EventSourceResponse(event_generator(), ping=10)` to send keepalive comments every 10 seconds. The Go code uses a 10-second keepalive ticker (chat.go line 79).
**Warning signs:** SSE connections dropping after ~60 seconds with no data.

### Pitfall 4: Retry on Non-Retryable Errors

**What goes wrong:** Retrying on 401 (bad API key) or 400 (malformed request) wastes time and masks the real error.
**How to avoid:** Only retry on `429` (rate limit), `502`/`503` (transient server errors), and connection errors (`httpx.ConnectError`, `httpx.ReadTimeout`). Raise immediately on 4xx client errors (except 429).

### Pitfall 5: httpx Client Not Closed on Shutdown

**What goes wrong:** The `httpx.AsyncClient` is never closed, causing resource warnings and potential connection leaks.
**How to avoid:** Create the client in the FastAPI lifespan context manager. Close it in the `yield` teardown.

```python
@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    client = OpenRouterClient(...)
    app.state.llm_client = client
    yield
    # Shutdown
    await client.close()
```

## Code Examples

### OpenRouter Request/Response Models

```python
from pydantic import BaseModel

class OpenRouterMessage(BaseModel):
    role: str   # "system" | "user" | "assistant"
    content: str

class OpenRouterRequest(BaseModel):
    model: str
    messages: list[OpenRouterMessage]
    stream: bool = True
    temperature: float = 1.0

class OpenRouterStreamDelta(BaseModel):
    content: str = ""

class OpenRouterStreamChoice(BaseModel):
    delta: OpenRouterStreamDelta
    finish_reason: str | None = None

class OpenRouterStreamChunk(BaseModel):
    choices: list[OpenRouterStreamChoice]
```

### Config Additions

```python
# Add to existing Settings class in config.py
class Settings(BaseSettings):
    # ... existing fields ...

    # OpenRouter
    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    openrouter_model: str = "minimax/minimax-m2.7"  # Match Go default
    ai_temperature: float = 1.0                       # Match Go default

    # Timeouts
    llm_timeout: int = 600  # seconds, match Go's LLMTimeout
```

### Chat Request Model

```python
class ChatRequest(BaseModel):
    container_id: str
    message: str
    attachments: list[Attachment] = []
    session_id: str | None = None

class Attachment(BaseModel):
    type: str
    data: str
    name: str
    mime_type: str = Field(alias="mimeType")
    size: int
```

### Minimal Chat Pipeline (Phase 2 scope)

```python
async def run_chat_pipeline(request: ChatRequest, bus: ConversationEventBus, client: OpenRouterClient):
    """Phase 2: Simple prompt -> stream -> done. No context building, no tool execution."""
    import uuid

    try:
        # 1. Status: analyzing
        await bus.emit("status", {"status": "analyzing", "message": "Analyzing your request..."})

        # 2. Echo user message
        user_id = str(uuid.uuid4())
        await bus.emit("user", {
            "id": user_id,
            "content": request.message,
            "attachments": [a.model_dump() for a in request.attachments],
        })

        # 3. Build simple messages (no context building yet -- Phase 4)
        messages = [
            {"role": "system", "content": "You are a helpful AI assistant."},
            {"role": "user", "content": request.message},
        ]

        # 4. Stream from OpenRouter
        full_response = []
        first_token = True
        assistant_id = str(uuid.uuid4())

        async for token in client.stream_chat(messages):
            if first_token:
                await bus.emit("status", {"status": "planning", "message": "AI is planning..."})
                first_token = False
            full_response.append(token)
            await bus.emit("assistant", {"content": token})

        # 5. Done
        await bus.emit("status", {"status": "ready", "message": "Application is ready!"})
        await bus.emit_done({
            "id": assistant_id,
            "hasCommands": False,
            "commands": 0,
        })

    except Exception as e:
        logger.error("chat_pipeline_error", error=str(e))
        await bus.emit_error(str(e))
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| openai SDK for OpenRouter | httpx direct calls | Project decision | Fewer deps, full control over streaming and retry |
| sync requests library | httpx async | Standard since 2023 | Non-blocking I/O for concurrent streams |
| Manual retry loops | tenacity decorators | Mature library | Cleaner code, battle-tested backoff algorithms |
| Raw StreamingResponse for SSE | sse-starlette | sse-starlette 2.x+ | Proper W3C SSE compliance, keepalive, disconnect detection |

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | pytest 8.x + pytest-asyncio 0.24+ |
| Config file | `ai-python/pyproject.toml` (exists, `asyncio_mode = "auto"`) |
| Quick run command | `cd ai-python && python -m pytest tests/ -x -q` |
| Full suite command | `cd ai-python && python -m pytest tests/ -v` |

### Phase Requirements -> Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| LLM-05 | OpenRouter call with retry on 429/connection error | unit (mock httpx) | `cd ai-python && python -m pytest tests/test_llm_client.py -x` | No -- Wave 0 |
| STRM-01 | Token-by-token SSE stream from OpenRouter | integration (mock httpx, real FastAPI) | `cd ai-python && python -m pytest tests/test_streaming.py -x` | No -- Wave 0 |
| STRM-02 | Status events appear at correct processing stages | unit | `cd ai-python && python -m pytest tests/test_streaming.py::test_status_events -x` | No -- Wave 0 |

### Sampling Rate

- **Per task commit:** `cd ai-python && python -m pytest tests/ -x -q`
- **Per wave merge:** `cd ai-python && python -m pytest tests/ -v`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps

- [ ] `ai-python/tests/test_llm_client.py` -- covers LLM-05 (retry, streaming, error handling)
- [ ] `ai-python/tests/test_streaming.py` -- covers STRM-01, STRM-02 (SSE output, status events)
- [ ] `ai-python/tests/conftest.py` -- shared fixtures (mock httpx client, test app)
- [ ] Install httpx, sse-starlette, tenacity in main dependencies

## Open Questions

1. **httpx-sse vs manual line parsing for OpenRouter**
   - What we know: OpenRouter's SSE format is simple (single-line `data:` events). The Go code uses a simple line scanner.
   - What's unclear: Whether httpx-sse adds value for this simple case or just adds dependency weight.
   - Recommendation: Start with manual `aiter_lines()` parsing (matching Go approach). Add httpx-sse only if edge cases appear. Keep httpx-sse in dependencies as fallback.

2. **Error events during streaming**
   - What we know: OpenRouter docs say if an error occurs after streaming starts, it's sent as an SSE event (not HTTP status change). The Go code doesn't explicitly handle mid-stream errors.
   - What's unclear: Exact format of mid-stream error SSE events from OpenRouter.
   - Recommendation: Catch JSON decode errors and connection drops. Log and emit error event to client.

## Sources

### Primary (HIGH confidence)
- `backend-go/internal/services/llm.go` lines 630-725 -- OpenRouter streaming implementation (exact contract)
- `backend-go/internal/routes/chat.go` -- SSE transport layer with keepalive and disconnect handling
- `frontend/src/app/projects/components/WorkspaceDashboard.tsx` -- Frontend SSE event consumption (type/data contract)
- `backend-go/internal/config/config.go` -- OpenRouter config defaults (model, temperature, base URL)

### Secondary (MEDIUM confidence)
- [httpx PyPI](https://pypi.org/project/httpx/) -- v0.28.1 verified
- [sse-starlette PyPI](https://pypi.org/project/sse-starlette/) -- v3.2.0 verified
- [tenacity PyPI](https://pypi.org/project/tenacity/) -- v9.1.4 verified
- [OpenRouter Streaming Docs](https://openrouter.ai/docs/api/reference/streaming) -- SSE format confirmation

### Tertiary (LOW confidence)
- [httpx-sse PyPI](https://pypi.org/project/httpx-sse/) -- v0.4.3, beta software per author

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- httpx, sse-starlette, tenacity are well-established; versions verified via PyPI
- Architecture: HIGH -- directly derived from existing Go implementation with exact event contract
- Pitfalls: HIGH -- identified from Go code analysis and async Python best practices

**Research date:** 2026-03-18
**Valid until:** 2026-04-18 (stable domain, unlikely to change)
