# Phase 3: SSE Contract & API Gateway - Research

**Researched:** 2026-03-18
**Domain:** SSE event contract alignment, backend-go <-> ai-python HTTP/WebSocket gateway
**Confidence:** HIGH

## Summary

Phase 3 bridges backend-go and ai-python so that chat requests flow from the frontend through backend-go to ai-python and SSE streams relay back with zero frontend changes. The critical constraint is **exact field-level SSE event compatibility** -- the frontend parses specific JSON field names from each event type, and any mismatch silently breaks the UI.

The Go backend currently handles all LLM logic internally (`services/llm.go`). Phase 3 requires: (1) ai-python exposes an HTTP endpoint that backend-go can POST to and receive an SSE stream back, (2) a WebSocket channel for bidirectional real-time updates, and (3) every SSE event from ai-python uses identical JSON field names and structure as the Go code currently emits.

**Primary recommendation:** Define Pydantic models for every SSE event type that exactly match the Go `StreamEvent` JSON output, then modify backend-go to proxy chat requests to ai-python (with a feature flag to fall back to the Go LLM service). The ai-python SSE endpoint already exists from Phase 2 but needs event payloads aligned to the Go contract.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| STRM-03 | AI service exposes HTTP API for backend-go to forward chat requests | Existing `POST /api/chat/stream` endpoint from Phase 2 needs request model alignment with Go's `sendMessageRequest` (message, attachments, stream fields). Backend-go needs a proxy route. |
| STRM-04 | AI service supports WebSocket for bidirectional real-time updates | New WebSocket endpoint needed in ai-python for real-time signals (cancel, context invalidation, status pushes). FastAPI native WebSocket support. |
| STRM-05 | SSE event contract matches existing Go implementation exactly (frontend zero changes) | Full event contract extracted below -- 7 event types with exact field names documented. |
</phase_requirements>

## Exact SSE Event Contract (from Go source)

This is the critical reference. Every field name, nesting level, and type must match exactly.

### Transport Format

The Go backend (`routes/chat.go`) sends SSE events as:
```
data: {"type":"<event_type>","data":{...}}\n\n
```

Stream termination:
```
data: [DONE]\n\n
```

Keepalive (every 10 seconds):
```
: keepalive\n\n
```

On error events, the stream sends `[DONE]` immediately after.

### Event Type 1: `status`

Emitted at multiple points during the pipeline. Frontend reads `data.data.status` and `data.data.message`.

```json
{
  "type": "status",
  "data": {
    "status": "<status_string>",
    "message": "<human_readable_message>"
  }
}
```

**Valid status values** (from Go source + frontend `GenerationStatus` type):
| Status | When Emitted (Go) | Frontend Behavior |
|--------|-------------------|-------------------|
| `"analyzing"` | Start of `runStream` | Shows "Analyzing requirements..." |
| `"planning"` | First token received from OpenRouter | Shows "Planning architecture..." |
| `"generating_frontend"` | First write command targets `src/` path | Shows "Generating frontend..." |
| `"generating_backend"` | First write command targets `backend/` path | Shows "Generating backend..." |
| `"generating_db"` | First command is `db-push` type | Shows "Creating database schema..." |
| `"building"` | Exec command found, or build verification | Shows "Building & compiling..." |
| `"fixing_errors"` | Build recovery attempt | Shows "Auto-fixing errors..." |
| `"ready"` | After all processing complete, before done | Shows "Ready" |

**Go source (llm.go:321):**
```go
ch <- StreamEvent{Type: "status", Data: map[string]string{"status": "analyzing", "message": "Analyzing your request..."}}
```

**Data type:** `map[string]string` -- both keys are always strings.

### Event Type 2: `user`

Echoes the user message back. Frontend reads `data.data.id`, `data.data.content`, `data.data.attachments`.

```json
{
  "type": "user",
  "data": {
    "id": "<uuid_string>",
    "content": "<user_message_text>",
    "attachments": [
      {
        "type": "image",
        "data": "<base64>",
        "name": "file.png",
        "mimeType": "image/png",
        "size": 12345
      }
    ]
  }
}
```

**Go source (llm.go:342-346):**
```go
ch <- StreamEvent{Type: "user", Data: map[string]interface{}{
    "id":          userMsg.ID,
    "content":     userMsg.Content,
    "attachments": userMsg.Attachments,
}}
```

**Key detail:** Attachments use `mimeType` (camelCase), matching the Go `Attachment` struct JSON tag. When no attachments, the field is an empty array `[]`, not null/omitted.

### Event Type 3: `assistant`

Streamed token-by-token. Frontend reads `data.data.content`. Frontend accumulates deltas.

```json
{
  "type": "assistant",
  "data": {
    "content": "<token_chunk>"
  }
}
```

**Go source (llm.go:712-714):**
```go
ch <- StreamEvent{
    Type: "assistant",
    Data: map[string]string{"content": content},
}
```

**CRITICAL:** The Go code sends `map[string]string{"content": content}` -- only the `content` field, NO `id` field on assistant chunks. The frontend uses a locally-generated streaming ID (`streaming-${Date.now()}`) and only gets the real ID from the `done` event. The current ai-python Phase 2 code (`pipeline.py:51`) matches this: `await bus.emit("assistant", {"content": token})`.

### Event Type 4: `exec_output`

Sent after guru-tag commands execute. Frontend reads `data.data.command`, `data.data.scope`, `data.data.output`, `data.data.exitCode`, `data.data.success`.

```json
{
  "type": "exec_output",
  "data": {
    "command": "<command_string>",
    "scope": "<backend|frontend>",
    "output": "<stdout/stderr>",
    "exitCode": 0,
    "success": true
  }
}
```

**Go source (llm.go:427-433):**
```go
ch <- StreamEvent{Type: "exec_output", Data: map[string]interface{}{
    "command":  er.Command,
    "scope":    er.Scope,
    "output":   er.Output,
    "exitCode": er.ExitCode,
    "success":  er.Success,
}}
```

**Key details:**
- `exitCode` is camelCase (not `exit_code`)
- `success` is boolean
- This is `map[string]interface{}` (mixed types)

### Event Type 5: `phase_update`

Sent when phase pipeline changes occur. Frontend reads `data.data.action` and optionally `data.data.key`, `data.data.summary`.

```json
// Plan created
{"type": "phase_update", "data": {"action": "plan_created"}}

// Phase auto-completed
{"type": "phase_update", "data": {"action": "phase_completed", "key": "<phase_key>"}}

// Phase ready for user approval
{"type": "phase_update", "data": {"action": "phase_ready", "key": "<phase_key>", "summary": "<summary>"}}
```

**Go source (llm.go:460, 481, 485):**
```go
ch <- StreamEvent{Type: "phase_update", Data: map[string]string{"action": "plan_created"}}
ch <- StreamEvent{Type: "phase_update", Data: map[string]string{"action": "phase_completed", "key": key}}
ch <- StreamEvent{Type: "phase_update", Data: map[string]string{"action": "phase_ready", "key": key, "summary": summary}}
```

**Frontend behavior:** On any `phase_update`, calls `getPhases(containerId)` to refresh from server. Does not parse data fields for display.

### Event Type 6: `error`

Sent on pipeline failure. Frontend reads `data.data.error`.

```json
{
  "type": "error",
  "data": {
    "error": "<error_message_string>"
  }
}
```

**Go source (llm.go:366):**
```go
ch <- StreamEvent{Type: "error", Data: map[string]string{"error": err.Error()}}
```

**Frontend behavior:** Shows toast with error message, creates error assistant message, resets loading state.

### Event Type 7: `done`

Final event before stream closes. Frontend reads `data.data.id`, `data.data.hasCommands`, `data.data.commands`.

```json
{
  "type": "done",
  "data": {
    "id": "<assistant_message_uuid>",
    "hasCommands": true,
    "commands": 5
  }
}
```

**Go source (llm.go:535-539):**
```go
ch <- StreamEvent{Type: "done", Data: map[string]interface{}{
    "id":          assistantMsg.ID,
    "hasCommands": processed.HasCommands,
    "commands":    len(processed.Commands),
}}
```

**Key details:**
- `hasCommands` is camelCase boolean
- `commands` is integer (count, not array)
- `id` is the final assistant message UUID -- frontend uses this to replace the temporary streaming ID
- After `done`, the Go handler sends `data: [DONE]\n\n` and closes

### Event Sequence (typical flow)

```
1. status {status: "analyzing", message: "Analyzing your request..."}
2. user {id: "...", content: "...", attachments: [...]}
3. status {status: "planning", message: "AI is planning..."}
4. assistant {content: "token1"}    (repeated N times)
5. assistant {content: "token2"}
   ...
6. status {status: "generating_frontend", message: "Writing frontend code..."}  (if commands)
7. exec_output {command: "...", ...}  (if exec commands ran)
8. phase_update {action: "..."}  (if phase changes)
9. status {status: "ready", message: "Application is ready!"}
10. done {id: "...", hasCommands: true, commands: 3}
--- stream closes with data: [DONE] ---
```

## Standard Stack

### Core (ai-python side)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| FastAPI | 0.115+ (existing) | HTTP + WebSocket endpoints | Already in use from Phase 1-2 |
| sse-starlette | 2.2+ (existing) | SSE response formatting | Already in use, handles ping/keepalive |
| Pydantic v2 | 2.10+ (existing) | Event contract models | Already in use for request validation |
| websockets | (via FastAPI/Starlette) | WebSocket support | Built into Starlette, no extra dep |

### Core (backend-go side -- modifications needed)
| Library | Existing | Purpose | Change Needed |
|---------|----------|---------|---------------|
| net/http | yes | HTTP client to ai-python | New: proxy SSE streams from ai-python |
| gin | yes | Router | New: route chat requests to ai-python conditionally |
| gorilla/websocket or nhooyr.io/websocket | TBD | WebSocket client to ai-python | New: WebSocket connection to ai-python |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| httpx | 0.28+ (existing) | HTTP client for backend-go calls from ai-python | Already used for OpenRouter; reuse for backend-go API calls |

## Architecture Patterns

### Recommended Project Structure Changes

```
ai-python/src/
  api/
    routes.py          # MODIFY: align ChatRequest with Go contract
    websocket.py       # NEW: WebSocket handler for bidirectional comms
    models.py          # MODIFY: add SSE event Pydantic models
    middleware.py       # NEW: request forwarding headers (auth, tenant)

backend-go/internal/
  services/
    ai_proxy.go        # NEW: HTTP/SSE proxy to ai-python
  routes/
    chat.go            # MODIFY: conditional routing to ai-python or Go LLM
  config/
    config.go          # MODIFY: add ai-python URL, feature flag
```

### Pattern 1: SSE Proxy in Go (backend-go forwards to ai-python)

**What:** backend-go makes an HTTP POST to ai-python's `/api/chat/stream`, reads the SSE response line-by-line, and re-emits each line to the frontend. This is a byte-level passthrough -- no JSON parsing needed.

**When:** All chat requests when ai-python routing is enabled.

**Why:** Avoids double-serialization. The frontend already speaks this exact SSE format. backend-go just pipes bytes through.

```go
// ai_proxy.go
func (p *AIProxy) StreamChat(w http.ResponseWriter, containerID, message string, attachments []Attachment) error {
    reqBody, _ := json.Marshal(map[string]interface{}{
        "container_id": containerID,
        "message":      message,
        "attachments":  attachments,
    })

    req, _ := http.NewRequest("POST", p.aiPythonURL+"/api/chat/stream", bytes.NewReader(reqBody))
    req.Header.Set("Content-Type", "application/json")

    resp, err := p.client.Do(req)
    if err != nil {
        return err
    }
    defer resp.Body.Close()

    // Set SSE headers
    w.Header().Set("Content-Type", "text/event-stream")
    w.Header().Set("Cache-Control", "no-cache, no-transform")
    w.Header().Set("Connection", "keep-alive")
    flusher := w.(http.Flusher)

    // Byte-level passthrough
    scanner := bufio.NewScanner(resp.Body)
    scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
    for scanner.Scan() {
        line := scanner.Text()
        fmt.Fprintf(w, "%s\n", line)
        flusher.Flush()
    }
    return scanner.Err()
}
```

### Pattern 2: Feature Flag for Routing

**What:** backend-go routes chat requests to either the internal Go LLM service or ai-python based on a config flag. This enables gradual migration.

**When:** Phase 3 implementation. Essential for safe rollout.

```go
// In chat.go handleStreamMessage
if cfg.UseAIPython {
    aiProxy.StreamChat(c.Writer, containerID, req.Message, req.Attachments)
} else {
    // Existing Go LLM path
    ch := llmService.SendMessageStream(containerID, req.Message, req.Attachments)
    // ... existing streaming logic
}
```

### Pattern 3: Pydantic Event Models (ai-python)

**What:** Typed Pydantic models for every SSE event that serialize to the exact Go JSON format.

**When:** All event emission in ai-python.

```python
from pydantic import BaseModel, Field

class StatusEventData(BaseModel):
    status: str
    message: str

class UserEventData(BaseModel):
    id: str
    content: str
    attachments: list[dict] = []

class AssistantEventData(BaseModel):
    content: str

class ExecOutputEventData(BaseModel):
    command: str
    scope: str
    output: str
    exit_code: int = Field(alias="exitCode", serialization_alias="exitCode")
    success: bool

class PhaseUpdateEventData(BaseModel):
    action: str
    key: str | None = None
    summary: str | None = None

class ErrorEventData(BaseModel):
    error: str

class DoneEventData(BaseModel):
    id: str
    has_commands: bool = Field(alias="hasCommands", serialization_alias="hasCommands")
    commands: int
```

### Pattern 4: WebSocket for Bidirectional Updates

**What:** WebSocket endpoint in ai-python that backend-go connects to for real-time signals that don't fit the SSE request-response model.

**When:** Cancellation signals, context invalidation notifications, live status pushes.

```python
# websocket.py
from fastapi import WebSocket, WebSocketDisconnect

@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    try:
        while True:
            data = await websocket.receive_json()
            msg_type = data.get("type")
            if msg_type == "cancel":
                # Cancel an in-progress stream
                session_id = data.get("session_id")
                await cancel_stream(session_id)
            elif msg_type == "invalidate_context":
                container_id = data.get("container_id")
                invalidate_cache(container_id)
            # ... handle other message types
    except WebSocketDisconnect:
        pass
```

### Anti-Patterns to Avoid

- **JSON re-serialization in Go proxy:** Do NOT parse ai-python's SSE events into Go structs and re-serialize. This risks field name changes. Use byte-level passthrough.
- **snake_case in SSE event data:** The frontend expects camelCase (`hasCommands`, `exitCode`, `mimeType`). Python's default Pydantic serialization uses snake_case. MUST use `serialization_alias` or `model_dump(by_alias=True)`.
- **Sending `id` in assistant chunks:** The Go code does NOT send an `id` field in assistant token events. Only the `done` event has `id`. Do not add it.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| SSE keepalive | Custom timer in route handler | `sse-starlette` `ping=10` parameter | Already handles keepalive comments correctly |
| WebSocket management | Custom connection pool | FastAPI/Starlette built-in WebSocket | Handles upgrade, ping/pong, disconnection |
| SSE line parsing in Go | Custom parser | `bufio.Scanner` line-by-line (already used) | Battle-tested in existing codebase |
| Feature flag system | Custom config watcher | Simple env var + config struct field | Over-engineering for a boolean toggle |

## Common Pitfalls

### Pitfall 1: camelCase vs snake_case Mismatch
**What goes wrong:** Pydantic serializes `has_commands` as `has_commands` instead of `hasCommands`. Frontend silently ignores the field; done event appears to have no commands.
**Why it happens:** Python convention is snake_case. Go JSON tags use camelCase. The mismatch is invisible until runtime.
**How to avoid:** Use `Field(serialization_alias="hasCommands")` and always call `model_dump(by_alias=True)`. Write a test that compares serialized output against the exact Go JSON strings.
**Warning signs:** Frontend "done" handler never triggers file refresh; exec_output console logs show `undefined` for command/scope.

### Pitfall 2: Attachments Field Missing or Null
**What goes wrong:** When there are no attachments, ai-python sends `"attachments": null` or omits the field. Go sends `"attachments": []`. Frontend may handle this differently.
**Why it happens:** Pydantic default for `list` is `[]` but if the field is `Optional[list]` it could be `None`.
**How to avoid:** Always default attachments to `[]`, never `None`. Ensure the ChatRequest model defaults to empty list (already correct in current code).
**Warning signs:** Frontend errors when destructuring attachments.

### Pitfall 3: SSE Double-Wrapping
**What goes wrong:** ai-python sends `data: {"type":"assistant","data":{"content":"hi"}}` but backend-go proxy wraps it again as `data: data: {...}` or adds extra newlines.
**Why it happens:** The Go proxy reads a line that starts with `data: ` and re-emits it with another `data: ` prefix.
**How to avoid:** In the byte-level passthrough, emit lines AS-IS without adding SSE prefixes. The lines from ai-python already include the `data: ` prefix.
**Warning signs:** Frontend fails to parse JSON (extra `data:` prefix in JSON string).

### Pitfall 4: Stream Termination Mismatch
**What goes wrong:** ai-python closes the SSE stream (HTTP response ends) but doesn't send `[DONE]`. Or sends `[DONE]` inside a JSON event instead of as raw `data: [DONE]`.
**Why it happens:** The `sse-starlette` library handles stream closure differently than raw Go SSE. The Go code explicitly writes `data: [DONE]\n\n` after the channel closes.
**How to avoid:** The current `sse-starlette` EventSourceResponse does NOT send `[DONE]` -- it just closes. BUT the Go proxy (`chat.go:107`) sends `data: [DONE]\n\n` when the upstream channel closes. So either: (a) ai-python sends `[DONE]` as final event, OR (b) backend-go proxy appends `[DONE]` after ai-python stream ends.
**Warning signs:** Frontend logs "Stream ended without [DONE] signal" (line 396 in api.ts).

### Pitfall 5: WebSocket Connection Lifecycle
**What goes wrong:** backend-go opens a WebSocket to ai-python on startup, ai-python restarts, WebSocket is dead, no reconnection.
**Why it happens:** WebSocket connections are stateful. Container restarts break them silently.
**How to avoid:** Implement reconnection logic in backend-go with exponential backoff. Use health check endpoint to verify ai-python is alive before WebSocket connect.
**Warning signs:** WebSocket messages silently dropped after ai-python container restart.

### Pitfall 6: Request Body Field Name Mismatch
**What goes wrong:** backend-go sends `{"containerId": "..."}` but ai-python expects `{"container_id": "..."}`.
**Why it happens:** Go uses camelCase JSON tags, Python convention is snake_case.
**How to avoid:** ai-python ChatRequest model must accept BOTH formats. Use Pydantic `alias` with `populate_by_name=True`. Or standardize on one format for the internal API (recommend snake_case for Python endpoint, let Go client use it directly).
**Warning signs:** 422 Validation Error from FastAPI.

## Code Examples

### Example 1: Aligned SSE Event Emission (ai-python)

```python
# src/api/models.py -- Event data models with camelCase serialization

from pydantic import BaseModel, Field
from typing import Any

class StatusEventData(BaseModel):
    status: str
    message: str

class AssistantEventData(BaseModel):
    content: str

class DoneEventData(BaseModel):
    id: str
    has_commands: bool = Field(default=False, serialization_alias="hasCommands")
    commands: int = Field(default=0)

    model_config = {"populate_by_name": True}

# Usage in pipeline:
await bus.emit("done", DoneEventData(
    id=assistant_id,
    has_commands=False,
    commands=0,
).model_dump(by_alias=True))
# Output: {"type": "done", "data": {"id": "...", "hasCommands": false, "commands": 0}}
```

### Example 2: Backend-go SSE Proxy (byte-level passthrough)

```go
func proxyAIPythonStream(c *gin.Context, aiPythonURL, containerID, message string, attachments []Attachment) {
    reqBody, _ := json.Marshal(map[string]interface{}{
        "container_id": containerID,
        "message":      message,
        "attachments":  attachments,
    })

    ctx, cancel := context.WithTimeout(c.Request.Context(), 600*time.Second)
    defer cancel()

    req, _ := http.NewRequestWithContext(ctx, "POST", aiPythonURL+"/api/chat/stream", bytes.NewReader(reqBody))
    req.Header.Set("Content-Type", "application/json")

    client := &http.Client{Timeout: 0}
    resp, err := client.Do(req)
    if err != nil {
        c.JSON(500, gin.H{"error": err.Error()})
        return
    }
    defer resp.Body.Close()

    // SSE headers
    c.Writer.Header().Set("Content-Type", "text/event-stream")
    c.Writer.Header().Set("Cache-Control", "no-cache, no-transform")
    c.Writer.Header().Set("Connection", "keep-alive")
    c.Writer.Header().Set("X-Accel-Buffering", "no")

    flusher := c.Writer

    scanner := bufio.NewScanner(resp.Body)
    scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

    for scanner.Scan() {
        line := scanner.Text()
        fmt.Fprintf(flusher, "%s\n", line)
        flusher.Flush()
    }

    // Ensure [DONE] is sent
    fmt.Fprintf(flusher, "data: [DONE]\n\n")
    flusher.Flush()
}
```

### Example 3: WebSocket Endpoint (ai-python)

```python
# src/api/websocket.py
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
import structlog

logger = structlog.get_logger()
router = APIRouter()

@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    logger.info("websocket_connected", client=websocket.client)

    try:
        while True:
            data = await websocket.receive_json()
            msg_type = data.get("type")

            if msg_type == "ping":
                await websocket.send_json({"type": "pong"})
            elif msg_type == "cancel_stream":
                session_id = data.get("session_id")
                # Cancel logic
                await websocket.send_json({"type": "ack", "ref": "cancel_stream"})
            elif msg_type == "invalidate_context":
                container_id = data.get("container_id")
                # Invalidation logic
                await websocket.send_json({"type": "ack", "ref": "invalidate_context"})

    except WebSocketDisconnect:
        logger.info("websocket_disconnected", client=websocket.client)
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Go handles all LLM logic | Go proxies to ai-python for LLM | Phase 3 (now) | Enables Python AI capabilities |
| Direct SSE from Go LLM service | SSE passthrough via Go proxy | Phase 3 (now) | Zero frontend changes required |
| No bidirectional channel | WebSocket for real-time signals | Phase 3 (now) | Enables cancel, context invalidation |

## Open Questions

1. **[DONE] Signal Ownership**
   - What we know: Go handler sends `data: [DONE]\n\n` after channel closes. sse-starlette does NOT send `[DONE]` by default.
   - What's unclear: Should ai-python emit `[DONE]` as an SSE event, or should the Go proxy always append it?
   - Recommendation: Have ai-python yield a raw `data: [DONE]\n\n` as the final item in its event generator. This keeps ai-python usable standalone AND via Go proxy. The Go proxy should check and only add `[DONE]` if not already present.

2. **WebSocket Message Protocol**
   - What we know: STRM-04 requires bidirectional real-time updates.
   - What's unclear: Exact message types needed beyond cancel/invalidation. Will backend-go push file change notifications to ai-python?
   - Recommendation: Start minimal -- support `ping/pong`, `cancel_stream`, `invalidate_context`. Add message types as Phase 4+ needs emerge.

3. **Auth Header Forwarding**
   - What we know: Frontend sends `Authorization: Bearer <token>` to backend-go. Backend-go authenticates the user.
   - What's unclear: Should backend-go forward auth headers to ai-python, or is the internal network trusted?
   - Recommendation: ai-python trusts internal requests (per REQUIREMENTS.md "Out of Scope" section). Backend-go should forward `container_id` and `user_id` as headers but NOT require auth tokens on ai-python.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | pytest 8.x + pytest-asyncio |
| Config file | None -- Wave 0 gap |
| Quick run command | `cd ai-python && python -m pytest tests/ -x -q` |
| Full suite command | `cd ai-python && python -m pytest tests/ -v` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| STRM-03 | ai-python accepts POST /api/chat/stream with Go-compatible request body | integration | `pytest tests/test_api_contract.py::test_chat_stream_request -x` | No -- Wave 0 |
| STRM-05 | Every SSE event type serializes to exact Go JSON format | unit | `pytest tests/test_sse_contract.py -x` | No -- Wave 0 |
| STRM-05 | Full event sequence matches Go flow (status->user->assistant->done) | integration | `pytest tests/test_api_contract.py::test_event_sequence -x` | No -- Wave 0 |
| STRM-04 | WebSocket endpoint accepts connection and handles ping/cancel messages | integration | `pytest tests/test_websocket.py -x` | No -- Wave 0 |
| STRM-05 | camelCase fields: hasCommands, exitCode, mimeType serialize correctly | unit | `pytest tests/test_sse_contract.py::test_camel_case_fields -x` | No -- Wave 0 |

### Sampling Rate
- **Per task commit:** `cd ai-python && python -m pytest tests/ -x -q`
- **Per wave merge:** `cd ai-python && python -m pytest tests/ -v`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `ai-python/tests/test_sse_contract.py` -- covers STRM-05 (exact JSON field matching)
- [ ] `ai-python/tests/test_api_contract.py` -- covers STRM-03, STRM-05 (HTTP endpoint + event sequence)
- [ ] `ai-python/tests/test_websocket.py` -- covers STRM-04
- [ ] `ai-python/tests/conftest.py` -- shared fixtures (FastAPI test client, mock LLM)
- [ ] `ai-python/pyproject.toml` -- add pytest, pytest-asyncio, httpx to dev deps
- [ ] Framework install: `cd ai-python && pip install pytest pytest-asyncio httpx`

## Sources

### Primary (HIGH confidence)
- `backend-go/internal/services/llm.go` -- Go StreamEvent struct (line 126-129), all event emissions (lines 321, 342, 366, 427, 460, 481, 485, 534-539, 588, 709, 712)
- `backend-go/internal/routes/chat.go` -- SSE transport format, [DONE] signal, keepalive (lines 71-128)
- `frontend/src/app/projects/components/WorkspaceDashboard.tsx` -- Frontend event parsing (lines 348-452, 646-760), GenerationStatus type (lines 73-82)
- `frontend/src/lib/backend/api.ts` -- SSE stream parsing, [DONE] handling (lines 317-412)
- `ai-python/src/api/routes.py` -- Existing Phase 2 SSE endpoint
- `ai-python/src/events/bus.py` -- Existing event bus
- `ai-python/src/llm/pipeline.py` -- Existing chat pipeline

### Secondary (MEDIUM confidence)
- FastAPI WebSocket documentation -- built-in Starlette WebSocket support
- sse-starlette library -- ping parameter, EventSourceResponse behavior

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- all libraries already in use from Phase 1-2
- Architecture: HIGH -- SSE proxy pattern is straightforward; Go source code fully analyzed
- SSE Contract: HIGH -- extracted every event type and field from Go source + frontend consumer
- Pitfalls: HIGH -- identified from direct code analysis of both sides
- WebSocket: MEDIUM -- requirements are clear but protocol details are minimal

**Research date:** 2026-03-18
**Valid until:** 2026-04-18 (stable -- contract is internal, not third-party)
