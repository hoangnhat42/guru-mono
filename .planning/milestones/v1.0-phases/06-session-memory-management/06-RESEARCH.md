# Phase 6: Session & Memory Management - Research

**Researched:** 2026-03-18
**Domain:** In-memory session management, LRU eviction, DB persistence, LLM conversation condensation
**Confidence:** HIGH

## Summary

Phase 6 implements chat session lifecycle management and intelligent memory condensation for the ai-python service. The Go backend already has a working implementation: in-memory sessions keyed by `container_id`, LRU eviction at 15 concurrent sessions, DB persistence via `chat_sessions` and `messages` tables, and hard-truncation at 30 messages. The Python service must replicate the session/persistence behavior and **upgrade** truncation to LLM-based condensation.

The key architectural decision is that ai-python does NOT have direct database access today. The docker-compose shows no `DATABASE_URL` env var for ai-python. Two options: (1) add direct PostgreSQL access to ai-python, or (2) route session CRUD through backend-go HTTP APIs. Option 1 is strongly recommended because session management is latency-sensitive (every chat request reads/writes sessions), and adding an HTTP hop for every message persistence would be wasteful. The Go backend already demonstrates direct DB access for sessions.

**Primary recommendation:** Add `asyncpg` for direct PostgreSQL access. Implement `SessionManager` with in-memory LRU cache (max 15 sessions), DB load-on-miss, fire-and-forget DB persistence. Implement `Condenser` that summarizes older messages via a cheap LLM call when token count approaches model context budget.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| AGNT-02 | AI service manages chat sessions in-memory with LRU eviction (max 15 concurrent) and DB persistence | Go reference implementation in `llm.go` lines 200-256; DB schema in `0000_initial_schema.sql`; asyncpg for DB access |
| LLM-03 | AI service condenses old conversation messages via summarization instead of hard-truncating | OpenHands `LLMSummarizingCondenser` pattern; use cheap model (gpt-4o-mini) for summarization; token counting via tiktoken |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| asyncpg | 0.30+ | PostgreSQL async driver | Fastest Python PostgreSQL driver; native async/await; used by FastAPI ecosystem |
| tiktoken | 0.9+ | Token counting | OpenAI's tokenizer; accurate counts for OpenRouter models; needed for budget enforcement |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| cachetools | 5.5+ (already installed) | LRU cache implementation | Session cache with TTL and maxsize |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| asyncpg | backend-go HTTP API for session CRUD | Adds latency per message; Go already does direct DB; ai-python needs its own DB access eventually |
| tiktoken | len(text) / 4 approximation | Inaccurate; could over/under-count by 30%+; condensation needs precision |
| Custom LRU | cachetools.LRUCache | cachetools already a dependency; battle-tested; no point hand-rolling |

**Installation:**
```bash
pip install asyncpg tiktoken
```

Add to `pyproject.toml` dependencies:
```toml
"asyncpg>=0.30",
"tiktoken>=0.9",
```

## Architecture Patterns

### Recommended Project Structure
```
ai-python/src/
  memory/
    __init__.py
    session.py         # SessionManager: LRU cache, DB load/persist, lifecycle
    store.py           # MessageStore: DB CRUD for messages table
    condenser.py       # Condenser: LLM summarization of old messages
    types.py           # ChatSession, ChatMessage dataclasses
  db/
    __init__.py
    pool.py            # asyncpg pool creation/shutdown
```

### Pattern 1: Session Manager with LRU + DB Fallback (from Go reference)

**What:** In-memory dict of sessions keyed by `container_id`. On cache miss, load from DB. On cache full (15), evict least-recently-used. Every message persisted to DB fire-and-forget.

**When to use:** Every chat request goes through SessionManager.

**Example:**
```python
# Source: Go llm.go GetOrCreateChatSession (lines 203-256)
from cachetools import LRUCache
import asyncio

class SessionManager:
    MAX_SESSIONS = 15

    def __init__(self, db_pool, condenser):
        self._cache: dict[str, ChatSession] = {}
        self._access_order: dict[str, float] = {}  # container_id -> last_access_timestamp
        self._lock = asyncio.Lock()
        self._db_pool = db_pool
        self._condenser = condenser

    async def get_or_create(self, container_id: str) -> ChatSession:
        async with self._lock:
            if container_id in self._cache:
                self._access_order[container_id] = time.time()
                return self._cache[container_id]

        # Load from DB (outside lock for concurrency)
        session = await self._load_from_db(container_id)

        async with self._lock:
            if len(self._cache) >= self.MAX_SESSIONS:
                self._evict_oldest()
            self._cache[container_id] = session
            self._access_order[container_id] = time.time()
        return session
```

### Pattern 2: Fire-and-Forget DB Persistence (from Go reference)

**What:** After adding a message to the in-memory session, persist to DB in a background task. Do not block the chat pipeline on DB writes.

**When to use:** Every user and assistant message.

**Why:** Go does `go s.persistMessage(...)` -- fire-and-forget. Python equivalent is `asyncio.create_task()`.

```python
# Source: Go llm.go line 349
async def add_message(self, session: ChatSession, role: str, content: str):
    msg = ChatMessage(role=role, content=content, timestamp=utcnow())
    session.messages.append(msg)
    session.updated_at = utcnow()
    # Trim in-memory (before condensation is added, use hard cap as safety)
    if len(session.messages) > 60:  # Keep more than Go's 30 since we'll condense
        session.messages = session.messages[-60:]
    # Fire-and-forget DB persist
    asyncio.create_task(self._persist_message(session.id, role, content))
```

### Pattern 3: LLM Condensation (from OpenHands LLMSummarizingCondenser)

**What:** When conversation history approaches the model's context window budget, summarize the older half of messages with a cheap/fast LLM call. Replace those messages with a single system message containing the summary.

**When to use:** Before building the API messages list, when token count exceeds threshold.

**Why:** Go hard-truncates at 30 messages, losing all context. Condensation preserves decisions, progress, and important context.

```python
# Source: OpenHands LLMSummarizingCondenser pattern (simplified for GURU)
class Condenser:
    CONDENSATION_PROMPT = """Summarize this conversation history concisely.
Preserve: key decisions, file paths modified, current task state, error context.
Skip: verbose code blocks, repeated greetings, routine status messages."""

    async def condense_if_needed(
        self, messages: list[ChatMessage], model_context_window: int
    ) -> list[dict]:
        """Returns messages ready for LLM API, with condensation if needed."""
        token_count = self.count_tokens(messages)
        # Reserve 30% of context for response + system prompt
        budget = int(model_context_window * 0.7)

        if token_count <= budget:
            return self._to_api_format(messages)

        # Split: keep recent messages, summarize older ones
        midpoint = len(messages) // 2
        older = messages[:midpoint]
        recent = messages[midpoint:]

        summary = await self._summarize(older)
        return [
            {"role": "system", "content": f"Previous conversation summary:\n{summary}"},
            *self._to_api_format(recent),
        ]
```

### Pattern 4: Token Budget Awareness per Model

**What:** Different OpenRouter models have different context windows. The condenser must know the active model's limit to decide when to condense.

**When to use:** Condenser initialization and every condensation check.

```python
# Model context windows (OpenRouter reports these)
MODEL_CONTEXT_WINDOWS = {
    "minimax/minimax-m2.5": 1_000_000,  # 1M context
    "anthropic/claude-sonnet-4": 200_000,
    "openai/gpt-4o": 128_000,
    "openai/gpt-4o-mini": 128_000,  # Also used for condensation calls
    "google/gemini-2.0-flash": 1_000_000,
}
# Fallback: 128k if model unknown
DEFAULT_CONTEXT_WINDOW = 128_000
```

### Anti-Patterns to Avoid
- **Hard-truncating messages:** The Go code does `sess.Messages = sess.Messages[len-30:]`. This loses critical context. Replace with condensation.
- **Blocking on DB writes:** Never await DB persistence in the hot path. Use fire-and-forget tasks.
- **Global lock for all sessions:** Use per-operation locking, not a global mutex. The Go code uses a single `sync.RWMutex` which is acceptable for Go but in Python we should minimize lock contention.
- **Storing condensation summaries in DB as regular messages:** Mark summaries with a distinct role (e.g., `"system"` with a metadata flag) so they're not counted as user/assistant turns.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Token counting | Character-based approximation | tiktoken | Off by 30%+; condensation needs precision |
| LRU eviction | Manual timestamp tracking + dict | cachetools.LRUCache or OrderedDict | Edge cases in concurrent access; well-tested implementations exist |
| PostgreSQL connection pooling | Manual connection management | asyncpg.create_pool() | Connection pooling, prepared statements, automatic reconnect |
| UUID generation | Custom ID schemes | Python uuid.uuid4() | Matches Go's uuid.New() and DB gen_random_uuid() |

## Common Pitfalls

### Pitfall 1: Race Condition on Session Load
**What goes wrong:** Two concurrent requests for the same container_id both see a cache miss, both load from DB, both try to insert into cache.
**Why it happens:** Async code with await points between check and insert.
**How to avoid:** Use asyncio.Lock for the cache check+insert path. The Go code uses sync.RWMutex for this exact reason (lines 203-256).
**Warning signs:** Duplicate session objects for same container, message loss.

### Pitfall 2: Token Count Drift
**What goes wrong:** Token count is calculated once but messages are added without recounting, leading to stale budget calculations.
**Why it happens:** Token counting is expensive; tempting to skip it.
**How to avoid:** Count tokens at condensation decision time, not at message-add time. Cache the count per message (immutable once created).
**Warning signs:** Context window overflow errors from OpenRouter.

### Pitfall 3: Condensation Infinite Loop
**What goes wrong:** Summary itself is too long, triggering another condensation, which triggers another...
**Why it happens:** No max-length constraint on summary output.
**How to avoid:** Set `max_tokens` on the condensation LLM call (e.g., 500 tokens). If summary still too long after condensation, fall back to keeping only most recent N messages.
**Warning signs:** Multiple condensation calls per request, increasing latency.

### Pitfall 4: Lost Messages on Service Restart
**What goes wrong:** Fire-and-forget DB persist tasks are cancelled on shutdown, losing the last few messages.
**Why it happens:** `asyncio.create_task()` tasks are cancelled when the event loop stops.
**How to avoid:** Track pending persist tasks in a set; on shutdown, `await asyncio.gather(*pending_tasks)` with a timeout.
**Warning signs:** Missing messages after service restart.

### Pitfall 5: DB Connection String Not Configured
**What goes wrong:** ai-python currently has no DATABASE_URL in docker-compose.yml.
**Why it happens:** Previous phases didn't need DB access; ai-python only talks to backend-go.
**How to avoid:** Add `DATABASE_URL` env var to ai-python in docker-compose.yml and Settings.
**Warning signs:** Connection refused errors on startup.

## Code Examples

### Database Pool Lifecycle
```python
# src/db/pool.py
import asyncpg

async def create_pool(database_url: str) -> asyncpg.Pool:
    """Create connection pool matching backend-go's PostgreSQL connection."""
    return await asyncpg.create_pool(
        database_url,
        min_size=2,
        max_size=10,
        command_timeout=10,
    )
```

### Session Load from DB (matching Go's GetOrCreateChatSession)
```python
# Source: Go llm.go lines 211-245, chat_repo.go GetOrCreateByContainerID
async def _load_from_db(self, container_id: str) -> ChatSession:
    """Load session and recent messages from PostgreSQL."""
    async with self._db_pool.acquire() as conn:
        # Find active session for container
        row = await conn.fetchrow(
            """SELECT id, project_id, container_id, title, is_active, created_at, updated_at
               FROM chat_sessions
               WHERE container_id = $1 AND is_active = true
               ORDER BY updated_at DESC LIMIT 1""",
            container_id,
        )
        if row:
            session_id = str(row["id"])
            # Load recent messages (Go loads MaxSessionMessages=30)
            msg_rows = await conn.fetch(
                """SELECT id, role, content, token_count, created_at
                   FROM messages
                   WHERE chat_session_id = $1
                   ORDER BY created_at ASC
                   LIMIT 60""",  # Load more than Go for condensation window
                row["id"],
            )
            messages = [
                ChatMessage(
                    id=str(r["id"]),
                    role=r["role"],
                    content=r["content"],
                    token_count=r["token_count"],
                    timestamp=r["created_at"],
                )
                for r in msg_rows
            ]
            return ChatSession(
                id=session_id,
                container_id=container_id,
                messages=messages,
            )
        else:
            # No session exists -- create will happen when backend-go
            # forwards the request (session created by Go side)
            # For ai-python, we create a lightweight in-memory session
            return ChatSession(
                id=str(uuid.uuid4()),
                container_id=container_id,
                messages=[],
            )
```

### Condensation Prompt (inspired by OpenHands)
```python
# Source: OpenHands LLMSummarizingCondenser condensation prompt (simplified)
CONDENSATION_SYSTEM_PROMPT = """You are a conversation summarizer for an AI coding assistant.
Given a conversation history between a user and an AI assistant building a web application,
create a concise summary that preserves:

1. USER INTENT: What the user is building and key requirements
2. DECISIONS MADE: Technology choices, architecture decisions
3. FILES MODIFIED: List of files created/edited with brief description
4. CURRENT STATE: What works, what's in progress, any errors
5. IMPORTANT CONTEXT: API endpoints, data models, environment details

Be concise. Use bullet points. Skip pleasantries and routine status messages.
Aim for 200-400 words."""
```

### Pipeline Integration Point
```python
# The pipeline (src/llm/pipeline.py) currently builds messages as:
#   messages = [system_prompt, user_message]
# After this phase, it becomes:
#   session = await session_manager.get_or_create(request.container_id)
#   await session_manager.add_message(session, "user", request.message)
#   history = await condenser.get_messages_for_llm(session, model_context_window)
#   messages = [system_prompt] + history
```

## State of the Art

| Old Approach (Go) | New Approach (Python) | Impact |
|--------------------|-----------------------|--------|
| Hard-truncate at 30 messages | LLM condensation when approaching token budget | Preserves context across long conversations |
| In-memory only with DB fallback | Same, but with proper async pool | Better connection management |
| No token counting | tiktoken-based counting | Accurate budget enforcement |
| Global mutex for all sessions | asyncio.Lock per critical section | Better concurrent throughput |

## Open Questions

1. **Session creation ownership**
   - What we know: Go backend creates chat_sessions in DB via `GetOrCreateByContainerID`. The DB has FK constraints (chat_sessions.project_id -> projects.id).
   - What's unclear: Should ai-python create sessions in DB, or rely on Go to create them and just read?
   - Recommendation: ai-python should READ sessions from DB but let Go CREATE them (Go knows the project_id). If ai-python gets a request for a container with no session, it operates in-memory and the session gets created when Go processes the next request. This avoids ai-python needing project lookup logic.

2. **Condensation model cost**
   - What we know: Condensation uses a separate LLM call with a cheap model.
   - What's unclear: How often will condensation trigger? Cost per condensation call?
   - Recommendation: Use `openai/gpt-4o-mini` for condensation (cheap, fast, 128k context). Set max_tokens=500 on the summary. Track condensation frequency in logs for cost monitoring.

3. **Database URL sharing**
   - What we know: ai-python currently has no DATABASE_URL. Backend-go uses `postgresql://guru:guru@guru-ai-db:5432/guru_db`.
   - What's unclear: Any concern about two services sharing the same DB?
   - Recommendation: Standard pattern for microservices sharing a database. asyncpg pool with max_size=10 won't conflict with Go's pool. Add DATABASE_URL to docker-compose.yml for ai-python service.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | pytest 8.0+ with pytest-asyncio |
| Config file | `ai-python/pyproject.toml` [tool.pytest.ini_options] |
| Quick run command | `cd ai-python && python -m pytest tests/ -x -q` |
| Full suite command | `cd ai-python && python -m pytest tests/ -v` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| AGNT-02 | Session get-or-create with LRU eviction | unit | `cd ai-python && python -m pytest tests/test_session.py -x` | No -- Wave 0 |
| AGNT-02 | Session DB load on cache miss | unit | `cd ai-python && python -m pytest tests/test_session.py::test_db_load -x` | No -- Wave 0 |
| AGNT-02 | LRU eviction at 15 sessions | unit | `cd ai-python && python -m pytest tests/test_session.py::test_lru_eviction -x` | No -- Wave 0 |
| AGNT-02 | Message persistence fire-and-forget | unit | `cd ai-python && python -m pytest tests/test_session.py::test_persist -x` | No -- Wave 0 |
| LLM-03 | Condenser triggers at token budget | unit | `cd ai-python && python -m pytest tests/test_condenser.py::test_trigger -x` | No -- Wave 0 |
| LLM-03 | Condensation produces valid summary | unit | `cd ai-python && python -m pytest tests/test_condenser.py::test_summarize -x` | No -- Wave 0 |
| LLM-03 | Pipeline uses session history | integration | `cd ai-python && python -m pytest tests/test_pipeline_session.py -x` | No -- Wave 0 |

### Sampling Rate
- **Per task commit:** `cd ai-python && python -m pytest tests/ -x -q`
- **Per wave merge:** `cd ai-python && python -m pytest tests/ -v`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/test_session.py` -- covers AGNT-02 (session manager, LRU, DB load)
- [ ] `tests/test_condenser.py` -- covers LLM-03 (condensation trigger, summary quality)
- [ ] `tests/test_pipeline_session.py` -- integration test for pipeline + session
- [ ] asyncpg + tiktoken must be added to pyproject.toml dependencies
- [ ] DATABASE_URL must be added to docker-compose.yml and Settings

## Sources

### Primary (HIGH confidence)
- Go reference: `backend-go/internal/services/llm.go` -- Session management, LRU eviction, DB persistence, message truncation (1208 lines, complete working implementation)
- Go reference: `backend-go/internal/repositories/chat_repo.go` -- DB queries for chat_sessions table
- Go reference: `backend-go/internal/repositories/message_repo.go` -- DB queries for messages table
- Go reference: `backend-go/internal/models/models.go` -- ChatSession and Message model definitions
- DB schema: `backend-go/migrations/0000_initial_schema.sql` -- Full table definitions with indexes
- OpenHands: `openhands/memory/condenser/impl/llm_summarizing_condenser.py` -- LLM-based condensation pattern with rolling window

### Secondary (MEDIUM confidence)
- Architecture research: `.planning/research/ARCHITECTURE.md` -- Pattern 6 (Conversation Memory with Condensation)
- Docker-compose: `docker-compose.yml` -- Service configuration, DB connection string pattern

### Tertiary (LOW confidence)
- Token counting accuracy: tiktoken matches OpenAI tokenizers but may diverge slightly for non-OpenAI models on OpenRouter. Acceptable for budget estimation (not billing).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - asyncpg and tiktoken are well-established; Go reference provides exact DB schema
- Architecture: HIGH - Direct port of Go patterns with condensation upgrade; OpenHands provides proven condensation pattern
- Pitfalls: HIGH - Identified from Go code analysis (race conditions, truncation behavior) and async Python patterns

**Research date:** 2026-03-18
**Valid until:** 2026-04-18 (stable domain, no rapidly-changing dependencies)
