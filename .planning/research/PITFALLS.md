# Domain Pitfalls

**Domain:** Python AI service for full-stack development platform
**Researched:** 2026-03-18

## Critical Pitfalls

Mistakes that cause rewrites or major issues.

### Pitfall 1: Breaking the SSE Contract During Migration

**What goes wrong:** ai-python emits events with slightly different field names, types, or ordering than the Go service. Frontend breaks silently -- chat appears to work but status updates, phase transitions, or exec output disappear.

**Why it happens:** The StreamEvent contract is implicit (no shared schema). The Go code uses `map[string]string` and `map[string]interface{}` with specific key names like `"status"`, `"message"`, `"content"`, `"hasCommands"`. Easy to miss one.

**Consequences:** Users see broken UI. Debugging is painful because SSE events are fire-and-forget.

**Prevention:** Extract the exact event schema from Go code into a Pydantic model in ai-python. Write integration tests that compare Go and Python SSE output for the same input. Test every event type: `user`, `assistant`, `status`, `exec_output`, `phase_update`, `done`, `error`.

**Detection:** Frontend console errors, missing status indicators, chat messages that never show "done".

### Pitfall 2: Blocking the Event Loop with Synchronous Code

**What goes wrong:** A synchronous library call (file I/O, CPU-heavy regex parsing, blocking HTTP request) freezes all concurrent SSE streams. One slow request blocks all users.

**Why it happens:** Python's asyncio is cooperative. One blocking call in an async handler stops the entire event loop. Easy to accidentally use `requests` instead of `httpx`, or call a sync DB driver.

**Consequences:** All concurrent streams freeze. Tokens stop flowing. Users see hung UI.

**Prevention:** Use `httpx` (async) for all HTTP calls. Use `asyncpg` (async) for DB. Run CPU-heavy work (regex parsing, token counting) in `asyncio.to_thread()`. Lint for sync imports (`requests`, `psycopg2`). Use `uvicorn --workers N` for process-level concurrency as a safety net.

**Detection:** Sudden latency spikes across all concurrent users. Monitoring TTFB (time to first token) variance.

### Pitfall 3: Guru-Tag Parsing Edge Cases

**What goes wrong:** Regex patterns for guru-tags don't handle edge cases that the Go regexes do (or vice versa). LLM output contains unexpected variations: extra whitespace in attributes, nested tags, unclosed tags, content with regex special characters.

**Why it happens:** The Go regexes were battle-tested over time. Porting regex from Go to Python introduces subtle differences in regex engine behavior (`(?s)` flag, greedy vs lazy matching, group indexing).

**Consequences:** Files written with wrong content, commands silently dropped, partial file writes that corrupt projects.

**Prevention:** Port the Go test cases first (if they exist). Write comprehensive regex tests with edge cases: empty content, multiline content, special chars in file paths, multiple tags of same type, interleaved tag types. Run both Go and Python parsers against the same corpus and diff results.

**Detection:** Files with missing or corrupted content after AI generation.

### Pitfall 4: Context Window Overflow

**What goes wrong:** System prompt + conversation history + project context exceeds model's context window. API returns an error, or worse, silently truncates and the LLM loses critical context.

**Why it happens:** Current Go code has char limits (30K context, 6K per file, 4K file tree) but doesn't count tokens. Different models have different context windows (4K to 200K+). Model routing per agent role means different limits per agent.

**Consequences:** API errors on large projects. Silent truncation causing hallucinated code that doesn't match project structure.

**Prevention:** Use tiktoken for accurate token counting before API calls. Implement a context budget system: allocate tokens for system prompt, context, conversation history, and response. Trim lowest-priority content first (old context files, then non-priority source files, then conversation history via condensation).

**Detection:** OpenRouter 4xx errors with "context length exceeded", or generated code that references files/functions that don't exist in the project.

## Moderate Pitfalls

### Pitfall 5: Race Conditions in Concurrent Tool Execution

**What goes wrong:** Multiple guru-write commands execute concurrently against backend-go API. File writes interleave. A rename and write to the same file race.

**Prevention:** Execute tool commands sequentially by default (matching current Go behavior). Only enable parallel execution as an explicit opt-in with dependency analysis between commands.

### Pitfall 6: Session State Divergence Between ai-python and backend-go DB

**What goes wrong:** In-memory session state in ai-python diverges from what's persisted in the database. After ai-python restart, sessions reload from DB and miss recent messages.

**Prevention:** Persist messages synchronously (or with async confirmation) before sending the "done" event. On startup, always load from DB. Use the same persistence pattern as the Go code (fire-and-forget is risky but matches current behavior).

### Pitfall 7: OpenRouter Streaming SSE Parsing Fragility

**What goes wrong:** OpenRouter SSE stream has edge cases: keepalive comments (`:` prefix lines), empty lines between events, partial JSON chunks split across TCP packets, `[DONE]` sentinel.

**Prevention:** Port the exact SSE parsing logic from Go's `streamOpenRouter`. Use httpx's async streaming with line-by-line processing. Handle: empty lines, comment lines, partial data lines, `[DONE]` sentinel, malformed JSON chunks (log and skip).

### Pitfall 8: Memory Leaks from Unclosed SSE Connections

**What goes wrong:** Client disconnects mid-stream but server keeps processing. The agent loop continues, LLM tokens keep flowing, tool commands execute, but nobody is listening.

**Prevention:** Use `asyncio.CancelledError` handling. Check if the SSE connection is still alive before each event emit. Use `request.is_disconnected()` in FastAPI. Set timeouts on the entire pipeline (match Go's 600s LLMTimeout).

### Pitfall 9: Instruction/Example Files Not Found in Docker

**What goes wrong:** Context loader looks for instruction files at relative paths that work in development but not in the Docker container. The Go code tries three candidate paths (`instructions`, `../instructions`, `backend-go/instructions`).

**Prevention:** Use absolute paths in Docker. Mount instruction files into the ai-python container or copy them during Docker build. Make the instruction path configurable via environment variable.

## Minor Pitfalls

### Pitfall 10: File Path Normalization Differences

**What goes wrong:** The Go `normalizeFilePath` function has specific rules: auto-prefix `src/` for non-top-level files, leave `backend/` paths alone, skip config files. Python port misses edge cases.

**Prevention:** Port the exact normalization logic with the same test cases. The Go function has clear rules for top-level files (package.json, tsconfig.json, etc.), backend paths, and public directory.

### Pitfall 11: Temperature/Model Config Drift

**What goes wrong:** ai-python uses different default temperature or model than backend-go. Generated code quality changes unexpectedly.

**Prevention:** Read model and temperature from the same config source (environment variables). Document defaults clearly.

### Pitfall 12: Docker Compose Networking

**What goes wrong:** ai-python container cannot reach backend-go container. Service discovery fails because container names or network config is wrong.

**Prevention:** Use Docker Compose service names for inter-service communication. Test the full docker-compose stack early (Phase 1). Configure `BACKEND_GO_URL` as an environment variable defaulting to `http://backend-go:9933`.

## Phase-Specific Warnings

| Phase Topic | Likely Pitfall | Mitigation |
|-------------|---------------|------------|
| FastAPI + SSE setup | Blocking event loop (Pitfall 2) | Audit all imports for sync libraries. Use ruff rule to catch `import requests` |
| OpenRouter streaming | SSE parsing edge cases (Pitfall 7) | Port Go parsing logic exactly. Test with real OpenRouter responses |
| Guru-tag parser | Regex porting bugs (Pitfall 3) | Write tests first, then implement. Compare outputs against Go |
| Context building | Token overflow (Pitfall 4) | Implement token counting from day one, not as afterthought |
| backend-go integration | Networking in Docker (Pitfall 12) | Test docker-compose early, before building complex features |
| Multi-agent orchestration | State management complexity | Keep agents stateless (Pattern 1 from ARCHITECTURE.md) |
| Session persistence | State divergence (Pitfall 6) | Decide sync vs async persistence up front. Document tradeoffs |

## Sources

- Existing Go codebase analysis (identified specific patterns and edge cases)
- OpenHands v1 migration learnings (EventStream complexity, moved to simpler model)
- FastAPI SSE streaming documentation and known issues
- Docker networking documentation
