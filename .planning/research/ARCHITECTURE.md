# Architecture Patterns

**Domain:** Python AI service for full-stack development platform (code generation, multi-agent orchestration, sandbox execution)
**Researched:** 2026-03-18

## Recommended Architecture

The ai-python service is structured as a **layered event-driven system** with clear boundaries between API transport, agent orchestration, LLM interaction, tool execution, and sandbox management. The design draws heavily from OpenHands SDK v1 patterns (event-sourced state, stateless agents, action-observation tool contract) but simplifies where GURU's scope is narrower.

### High-Level System Diagram

```
                    Frontend (Next.js)
                         |
                    SSE / HTTP
                         |
                    backend-go
                    (proxy layer)
                    /          \
              HTTP/REST    WebSocket
                    \          /
                   ai-python (FastAPI)
                         |
          +--------------+--------------+
          |              |              |
     Agent Layer    LLM Layer     Sandbox Layer
     (orchestration) (OpenRouter)  (Docker exec)
          |              |              |
     Tool Registry  Streaming     Container API
          |          Pipeline          |
     Memory/State                 User Containers
```

### Component Boundaries

| Component | Responsibility | Communicates With | Package |
|-----------|---------------|-------------------|---------|
| **API Gateway** | HTTP routes, WebSocket handlers, SSE streaming to backend-go | Agent Orchestrator, Session Manager | `src/api/` |
| **Agent Orchestrator** | Multi-agent pipeline (PM -> Architect -> Engineer), agent selection, turn management | Agents, Event Bus | `src/agents/` |
| **Agent Definitions** | Stateless agent specs: system prompts, tool sets, model preferences per role | LLM Client, Tool Registry | `src/agents/` |
| **LLM Client** | OpenRouter SDK wrapper, streaming, model routing, token counting | OpenRouter API (external) | `src/llm/` |
| **Event Bus** | In-process pub/sub for agent events (actions, observations, status updates) | All internal components | `src/events/` |
| **Tool Registry** | Tool definitions, action-execution-observation contract, guru-tag parsing | Sandbox, File Service, backend-go API | `src/tools/` |
| **Response Processor** | Parse XML guru-tags from LLM output, extract commands, clean display content | Tool Registry, Event Bus | `src/tools/response_processor.py` |
| **Context Builder** | System prompt assembly: file tree, project contents, phase state, knowledge docs, examples | backend-go API (file/container data), Knowledge Store | `src/prompts/` |
| **Memory Manager** | Conversation history, context window management, condensation/summarization | LLM Client, Session Store | `src/memory/` |
| **Session Manager** | Chat session lifecycle, LRU eviction, persistence coordination | Memory Manager, Database | `src/memory/` |
| **Sandbox Client** | Docker exec interface for code execution in user containers | Docker API / backend-go container API | `src/sandbox/` |
| **Knowledge Store** | RAG document retrieval, embedding search, keyword matching | Embedding model, Document DB | `src/knowledge/` |

### Data Flow

#### Standard Chat Request (migrating existing Go flow)

```
1. backend-go receives user message via HTTP
2. backend-go forwards to ai-python POST /api/chat/stream
3. API Gateway creates SSE response, spawns async task
4. Session Manager loads/creates session for container_id
5. Context Builder assembles system prompt:
   a. Fetches file tree from backend-go API
   b. Fetches project file contents from backend-go API
   c. Loads phase pipeline state from backend-go API
   d. Loads knowledge base documents
   e. Matches keyword-triggered examples/context
6. Memory Manager builds message history (with condensation if needed)
7. LLM Client streams to OpenRouter, yields tokens
8. Each token chunk -> SSE event to backend-go -> frontend
9. On stream complete, Response Processor parses guru-tags
10. Tool Registry executes commands:
    a. guru-write -> POST to backend-go file API
    b. guru-exec -> Sandbox Client -> Docker exec in user container
    c. guru-add-dependency -> POST to backend-go package API
    d. guru-phase-complete -> POST to backend-go phase API
11. Build recovery: if backend files written, verify build via Sandbox Client
12. Memory Manager persists assistant message
13. SSE done event -> backend-go -> frontend
```

#### Multi-Agent Pipeline (new capability)

```
1. User describes a project -> triggers multi-agent pipeline
2. Agent Orchestrator selects PM Agent
3. PM Agent: analyzes requirements, outputs guru-plan with phases
   -> Event Bus emits PlanCreated event
4. Orchestrator advances to Architect Agent
5. Architect Agent: designs system structure, component boundaries
   -> Event Bus emits DesignComplete event
6. Orchestrator advances to Engineer Agent(s)
7. Engineer Agent: generates code phase by phase
   -> guru-write/guru-exec tags -> Tool execution
   -> Build verification -> Auto-fix loop if needed
   -> Event Bus emits PhaseComplete events
8. Each agent transition streams status updates to frontend
```

## Patterns to Follow

### Pattern 1: Stateless Agent with Immutable Config (from OpenHands SDK v1)

**What:** Agents are pure specifications (system prompt, tools, model, temperature). All mutable state lives in ConversationState, not the agent.

**When:** Always. This is the foundational pattern.

**Why:** Enables agent swapping mid-conversation (PM -> Architect -> Engineer), makes testing trivial, prevents state corruption bugs.

**Confidence:** HIGH (proven by OpenHands v1, well-documented in SDK paper)

```python
from dataclasses import dataclass, field
from typing import Callable

@dataclass(frozen=True)
class AgentConfig:
    """Immutable agent specification."""
    name: str
    system_prompt_template: str
    model: str = "anthropic/claude-sonnet-4"
    temperature: float = 0.7
    tools: tuple[str, ...] = ()  # tool names from registry
    max_turns: int = 10

# Agents are created once, reused across conversations
PM_AGENT = AgentConfig(
    name="pm",
    system_prompt_template="prompts/pm.txt",
    tools=("analyze_request", "create_plan"),
)
ENGINEER_AGENT = AgentConfig(
    name="engineer",
    system_prompt_template="prompts/engineer.txt",
    tools=("write_file", "exec_command", "add_dependency", "db_push"),
)
```

### Pattern 2: Event-Driven Communication (simplified from OpenHands EventStream)

**What:** Components communicate through typed events on an in-process async event bus. Events are append-only (immutable log).

**When:** For agent-to-orchestrator communication, status updates, and streaming coordination.

**Why:** Decouples agent logic from transport (SSE/WebSocket), enables adding subscribers without modifying agents, natural fit for streaming.

**Note:** OpenHands v1 moved AWAY from full EventStream for synchronous conversation flow due to thread/async ordering issues. GURU should use a **simplified event bus** -- async queues per conversation, not a global pub/sub.

**Confidence:** MEDIUM (OpenHands learned from overcomplicating this; simplified version is the right call)

```python
from enum import Enum
from dataclasses import dataclass
from asyncio import Queue
from typing import Any

class EventType(Enum):
    STATUS = "status"
    TOKEN = "token"
    ACTION = "action"          # agent wants to do something
    OBSERVATION = "observation"  # result of an action
    PHASE_UPDATE = "phase_update"
    EXEC_OUTPUT = "exec_output"
    ERROR = "error"
    DONE = "done"

@dataclass
class Event:
    type: EventType
    data: dict[str, Any]

class ConversationEventBus:
    """Per-conversation event queue. NOT a global pub/sub."""
    def __init__(self):
        self._queue: Queue[Event] = Queue()

    async def emit(self, event: Event):
        await self._queue.put(event)

    async def stream(self):
        """Yields events as SSE-compatible dicts."""
        while True:
            event = await self._queue.get()
            yield {"type": event.type.value, "data": event.data}
            if event.type == EventType.DONE:
                break
```

### Pattern 3: Action-Execution-Observation Tool Contract (from OpenHands)

**What:** Every tool interaction follows: Agent emits Action (intent) -> Executor runs it -> Observation returned to agent. All three are typed and validated.

**When:** For all tool calls (file write, exec, dependency add, etc.).

**Why:** Enables security review before execution, consistent error handling, clean separation between "what to do" and "how to do it."

**Confidence:** HIGH (proven pattern across OpenHands, LangChain, CrewAI)

```python
from pydantic import BaseModel

# Action: what the agent wants to do
class WriteFileAction(BaseModel):
    file_path: str
    content: str

class ExecCommandAction(BaseModel):
    command: str
    scope: str = "backend"  # "frontend" or "backend"

# Observation: what happened
class WriteFileObservation(BaseModel):
    success: bool
    file_path: str
    error: str | None = None

class ExecCommandObservation(BaseModel):
    success: bool
    output: str
    exit_code: int
```

### Pattern 4: SSE Streaming Pipeline (matching existing frontend contract)

**What:** ai-python streams SSE events through backend-go to frontend. The event format matches the existing `StreamEvent` contract exactly.

**When:** All chat interactions.

**Why:** Frontend should not need changes. The existing SSE contract (type: "user"|"assistant"|"status"|"exec_output"|"phase_update"|"done"|"error") is the API boundary.

**Confidence:** HIGH (direct migration requirement from existing Go code)

```python
from fastapi import FastAPI
from fastapi.responses import StreamingResponse
import json

app = FastAPI()

@app.post("/api/chat/stream")
async def chat_stream(request: ChatRequest):
    async def event_generator():
        bus = ConversationEventBus()
        # Spawn agent task
        task = asyncio.create_task(
            run_agent_pipeline(request, bus)
        )
        async for event in bus.stream():
            yield f"data: {json.dumps(event)}\n\n"
        await task

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
    )
```

### Pattern 5: Context Builder with Backend-Go as Data Source

**What:** ai-python does NOT access container filesystems directly. It calls backend-go APIs to get file trees, file contents, backend status, phase state. Context assembly logic lives in ai-python.

**When:** Every request that needs project context.

**Why:** backend-go already has Docker volume mounts and container management. Duplicating filesystem access in ai-python adds complexity and security surface. The context BUILDING logic (priority files, forbidden patterns, char limits, keyword matching) migrates to Python; the raw DATA stays in Go.

**Confidence:** HIGH (follows existing architecture constraint from PROJECT.md)

```python
class ContextBuilder:
    def __init__(self, backend_client: BackendGoClient):
        self.backend = backend_client
        self.instruction_loader = InstructionLoader()

    async def build_system_prompt(
        self, container_id: str, user_message: str
    ) -> str:
        # Parallel fetches from backend-go
        file_tree, file_contents, backend_status, phase_ctx, kb_docs = (
            await asyncio.gather(
                self.backend.get_file_tree(container_id),
                self.backend.get_smart_context(container_id),
                self.backend.get_backend_status(container_id),
                self.backend.get_phase_context(container_id),
                self.backend.get_knowledge_docs(container_id),
            )
        )
        # Assembly logic (migrated from Go)
        return self._assemble(
            user_message, file_tree, file_contents,
            backend_status, phase_ctx, kb_docs
        )
```

### Pattern 6: Conversation Memory with Condensation

**What:** When conversation history exceeds token budget, older messages are summarized by a fast/cheap LLM call and replaced with a condensation summary. The full history is preserved in the database; only the LLM-visible window is compressed.

**When:** Sessions exceeding ~30 messages or approaching model context limits.

**Why:** Current Go implementation hard-caps at 30 messages with simple truncation. Condensation preserves important context that truncation loses.

**Confidence:** HIGH (standard pattern, used by OpenHands, ChatGPT, Claude)

```python
class MemoryManager:
    MAX_MESSAGES = 30
    CONDENSATION_THRESHOLD = 25  # trigger condensation before hitting max

    async def get_llm_messages(self, session_id: str) -> list[Message]:
        messages = await self.store.get_messages(session_id)
        if len(messages) > self.CONDENSATION_THRESHOLD:
            # Summarize older half with cheap model
            summary = await self.llm.summarize(
                messages[:len(messages)//2],
                model="openai/gpt-4o-mini"
            )
            return [Message(role="system", content=f"Previous conversation summary: {summary}")] + messages[len(messages)//2:]
        return messages
```

## Anti-Patterns to Avoid

### Anti-Pattern 1: Global EventStream / Full Event Sourcing

**What:** Making every interaction an event in a global append-only log with deterministic replay capability.

**Why bad:** OpenHands v1 explicitly moved away from their original EventStream design because it caused thread/async ordering issues and added complexity without proportional benefit for synchronous conversation flows. GURU's conversations are request-response with streaming, not collaborative multi-user editing.

**Instead:** Per-conversation async queue (Pattern 2 above). Simple, testable, no ordering bugs.

### Anti-Pattern 2: ai-python Directly Accessing Container Filesystems

**What:** Mounting Docker volumes or SSH-ing into user containers from the Python service.

**Why bad:** Duplicates backend-go's container management, creates two sources of truth for file operations, increases security surface. Container lifecycle is Go's responsibility.

**Instead:** ai-python calls backend-go HTTP APIs for all container/file operations. ai-python owns the AI logic; backend-go owns the infrastructure.

### Anti-Pattern 3: Using a Full Agent Framework (LangChain/CrewAI/LangGraph)

**What:** Pulling in LangChain or CrewAI as the agent orchestration layer.

**Why bad:** GURU has very specific tool contracts (guru-write, guru-exec XML tags), a custom streaming protocol, and domain-specific patterns (phase pipelines, build recovery). Framework abstractions would fight these at every turn. The existing Go code shows the actual complexity is manageable without a framework -- it's ~1200 lines total.

**Instead:** Custom lightweight agent loop. The OpenHands SDK paper explicitly advocates composable primitives over monolithic frameworks. Use Pydantic for validation, asyncio for concurrency, and custom code for orchestration.

### Anti-Pattern 4: Parsing XML Tags in the Streaming Loop

**What:** Trying to parse guru-write/guru-exec tags as tokens arrive, before the full response is available.

**Why bad:** XML tags span many tokens. Partial parsing leads to false positives, corrupted file contents, and edge-case bugs. The current Go code correctly waits for full response before parsing.

**Instead:** Buffer the full response, then parse. Stream raw tokens to frontend for display; parse and execute after stream completes. This matches the existing Go behavior exactly.

### Anti-Pattern 5: Shared State Between Agent Instances

**What:** Having the PM agent and Engineer agent share mutable state or communicate through shared memory.

**Why bad:** Race conditions, unclear ownership, hard to test, impossible to replay.

**Instead:** Agents communicate through the event bus. The Orchestrator is the only component that manages cross-agent state (pipeline progress, phase completion).

## Scalability Considerations

| Concern | At 10 users | At 100 users | At 1000 users |
|---------|-------------|--------------|---------------|
| **Concurrent streams** | Single process handles fine | Need async properly (no blocking I/O) | Multiple worker processes via uvicorn |
| **Memory (sessions)** | In-memory LRU cache (current pattern) | Same, increase cache size | Redis for session state, evict aggressively |
| **LLM rate limits** | Not an issue | Queue requests per OpenRouter tier | Request queuing with priority, rate limiter |
| **Context building** | Sequential backend-go calls OK | Parallel async calls (Pattern 5) | Cache aggressively (30s TTL like current Go) |
| **Docker exec** | Direct calls | Connection pooling to backend-go | Dedicated sandbox proxy service |

## Suggested Build Order (Dependencies)

The architecture has clear dependency layers that dictate build order:

```
Phase 1: Foundation (no dependencies)
├── src/events/       <- Event types and ConversationEventBus
├── src/llm/          <- OpenRouter client with streaming
├── src/api/          <- FastAPI skeleton, health check, basic SSE endpoint
└── src/memory/       <- Session store (in-memory), message types

Phase 2: Core Pipeline (depends on Phase 1)
├── src/prompts/      <- System prompt templates, core instructions
├── src/tools/        <- Response processor (guru-tag parsing), tool contracts
├── src/agents/       <- Single agent definition (Engineer), agent loop
└── integration:      <- backend-go proxy wiring, SSE pass-through test

Phase 3: Context & Execution (depends on Phase 2)
├── src/prompts/context_builder.py  <- Full context assembly with backend-go API calls
├── src/sandbox/      <- Docker exec via backend-go API
├── src/tools/        <- File write, exec, dependency tools (calling backend-go)
└── build recovery    <- Auto-fix loop (existing pattern from Go)

Phase 4: Multi-Agent & Intelligence (depends on Phase 3)
├── src/agents/       <- PM, Architect, Engineer agents + Orchestrator
├── src/memory/       <- Condensation, summarization
├── src/knowledge/    <- RAG integration, embedding search
└── src/prompts/      <- Keyword-triggered examples/context (migrate from Go)

Phase 5: Production Hardening
├── WebSocket support <- For real-time bidirectional communication
├── Error handling    <- Retry logic, graceful degradation
├── Observability     <- Structured logging, metrics, tracing
└── Docker packaging  <- Dockerfile, docker-compose integration
```

**Key dependency insight:** Phase 2 produces a working single-agent chat that can replace the Go LLM service. This is the minimum viable migration target. Phases 3-5 add capabilities beyond what Go currently provides.

## Directory Structure (Recommended)

```
ai-python/
├── src/
│   ├── __init__.py
│   ├── main.py                    # FastAPI app factory, startup/shutdown
│   ├── config.py                  # Settings (Pydantic BaseSettings)
│   ├── api/
│   │   ├── __init__.py
│   │   ├── routes.py              # HTTP endpoints
│   │   ├── websocket.py           # WebSocket handlers (Phase 5)
│   │   ├── middleware.py          # Auth forwarding, tenant headers
│   │   └── models.py             # Request/response Pydantic models
│   ├── agents/
│   │   ├── __init__.py
│   │   ├── base.py               # AgentConfig, AgentLoop
│   │   ├── orchestrator.py       # Multi-agent pipeline manager
│   │   ├── pm.py                 # PM agent config
│   │   ├── architect.py          # Architect agent config
│   │   └── engineer.py           # Engineer agent config
│   ├── llm/
│   │   ├── __init__.py
│   │   ├── client.py             # OpenRouter SDK wrapper
│   │   ├── streaming.py          # Stream processing, token yielding
│   │   └── models.py             # Model registry, routing
│   ├── tools/
│   │   ├── __init__.py
│   │   ├── registry.py           # Tool registration and lookup
│   │   ├── response_processor.py # guru-tag XML parsing (migrate from Go)
│   │   ├── file_ops.py           # Write/rename/delete via backend-go
│   │   ├── exec.py               # Command execution via sandbox
│   │   ├── dependencies.py       # Package management via backend-go
│   │   └── contracts.py          # Action/Observation Pydantic models
│   ├── memory/
│   │   ├── __init__.py
│   │   ├── session.py            # Session manager with LRU
│   │   ├── store.py              # Message persistence
│   │   └── condenser.py          # History condensation/summarization
│   ├── prompts/
│   │   ├── __init__.py
│   │   ├── context_builder.py    # System prompt assembly
│   │   ├── instruction_loader.py # Load examples/context from disk
│   │   └── templates/            # Prompt template files
│   │       ├── core.txt
│   │       ├── pm.txt
│   │       ├── architect.txt
│   │       └── engineer.txt
│   ├── sandbox/
│   │   ├── __init__.py
│   │   ├── client.py             # Docker exec via backend-go API
│   │   └── build_recovery.py     # Auto-fix build errors
│   ├── knowledge/
│   │   ├── __init__.py
│   │   ├── retriever.py          # RAG document retrieval
│   │   └── embeddings.py         # Embedding generation
│   ├── events/
│   │   ├── __init__.py
│   │   ├── types.py              # Event type definitions
│   │   └── bus.py                # ConversationEventBus
│   └── clients/
│       ├── __init__.py
│       └── backend_go.py         # HTTP client for backend-go APIs
├── tests/
│   ├── test_response_processor.py
│   ├── test_agents.py
│   ├── test_memory.py
│   └── test_context_builder.py
├── pyproject.toml
├── Dockerfile
└── .env.example
```

## Communication Contracts

### backend-go -> ai-python (HTTP)

```
POST /api/chat/stream
  Body: { container_id, message, attachments[], session_id? }
  Response: SSE stream (text/event-stream)
  Events: { type: "user"|"assistant"|"status"|"exec_output"|"phase_update"|"done"|"error", data: {} }

POST /api/chat/freetext
  Body: { message, context? }
  Response: SSE stream (no container context)

GET /api/sessions/{container_id}/messages
  Query: limit, offset
  Response: { messages[], session_id, total }

DELETE /api/sessions/{container_id}
  Response: 204

GET /health
  Response: { status: "ok" }
```

### ai-python -> backend-go (HTTP)

```
GET  /internal/containers/{id}/file-tree     -> file tree JSON
GET  /internal/containers/{id}/files/{path}  -> file content
POST /internal/containers/{id}/files/{path}  -> write file
POST /internal/containers/{id}/exec          -> run command in container
POST /internal/containers/{id}/dependencies  -> add package
GET  /internal/containers/{id}/backend-status -> backend process status
GET  /internal/projects/{id}/phases          -> phase pipeline state
POST /internal/projects/{id}/phases/{key}/complete -> mark phase done
GET  /internal/projects/{id}/knowledge       -> knowledge base docs
```

**Note:** The `/internal/` prefix on backend-go endpoints signals these are service-to-service APIs, not exposed to frontend. backend-go needs new internal routes for ai-python consumption.

## Sources

- [OpenHands Software Agent SDK Paper](https://arxiv.org/html/2511.03690v1) - Architecture principles, event-sourced state, tool contracts
- [OpenHands SDK Documentation](https://docs.openhands.dev/sdk) - V1 architecture overview
- [OpenHands GitHub](https://github.com/OpenHands/OpenHands) - Reference implementation
- [AIO Sandbox](https://github.com/agent-infra/sandbox) - Docker sandbox REST API patterns
- [Docker Sandboxes](https://docs.docker.com/ai/sandboxes/) - Secure agent isolation patterns
- [FastAPI SSE for LLM Streaming](https://medium.com/@2nick2patel2/fastapi-server-sent-events-for-llm-streaming-smooth-tokens-low-latency-1b211c94cff5) - SSE streaming patterns
- [Agent Service Toolkit](https://github.com/JoshuaC215/agent-service-toolkit) - FastAPI + LangGraph reference
- Existing codebase: `backend-go/internal/services/llm.go` (1208 lines), `response_processor.go`, `tool_processor.go`, `context_loader.go`
