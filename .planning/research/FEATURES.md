# Feature Landscape

**Domain:** Python AI service for full-stack development platform
**Researched:** 2026-03-18

## Table Stakes

Features that must exist for ai-python to replace the current Go AI service. Missing = regression.

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| SSE streaming chat | Current UX depends on token-by-token streaming | Medium | Must match existing StreamEvent contract exactly |
| System prompt with project context | File tree, file contents, backend status injected into every LLM call | Medium | Logic migrates from Go; data fetched from backend-go API |
| Guru-tag parsing and execution | `guru-write`, `guru-exec`, `guru-rename`, `guru-delete`, `guru-add-dependency`, `guru-db-push` | Medium | Regex parsing migrates from Go response_processor.go |
| Build error auto-recovery | Detect compile failures, send errors back to LLM, auto-fix (max 2 retries) | Low | Direct port from Go attemptBuildRecovery |
| Phase pipeline management | `guru-plan`, `guru-phase-complete`, `guru-phase-start` tag processing | Medium | Orchestration logic migrates; DB operations via backend-go |
| Session management with LRU eviction | In-memory sessions, max 15 concurrent, LRU eviction, DB persistence | Low | Direct port from Go session management |
| Context cache with TTL | 30-second cache for system prompts, invalidation on file changes | Low | Direct port |
| Keyword-triggered examples/context | Analyze user message, load relevant instruction files | Low | Direct port from Go ContextLoader |
| Tool call processing | `load_examples` tag parsing and execution | Low | Direct port from Go tool_processor.go |
| Status events during processing | "analyzing", "planning", "generating_frontend", "building", "fixing_errors", "ready" | Low | Must emit same status types as current Go |

## Differentiators

Features beyond current Go capabilities. These justify the Python migration.

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Multi-agent orchestration | PM -> Architect -> Engineer pipeline produces better structured code | High | Core reason for Python migration |
| Conversation condensation | Summarize old messages instead of truncating. Preserves context in long sessions | Medium | Current Go hard-truncates at 30 messages |
| RAG / Knowledge base search | Embedding-based retrieval instead of keyword matching | Medium | Current Go uses keyword triggers only |
| Model routing per agent role | Different models for architecture vs code gen vs summaries | Low | OpenRouter makes this trivial |
| Structured tool calling | LLM native function calling instead of XML tag parsing | Medium | Reduces parsing errors. Keep XML as fallback |
| Parallel tool execution | Execute multiple guru-write commands concurrently | Low | Current Go is sequential. Async Python makes parallel easy |
| Agent memory across sessions | Remember decisions and patterns from prior sessions | High | Not in current Go. Requires persistent memory + retrieval |

## Anti-Features

Features to explicitly NOT build.

| Anti-Feature | Why Avoid | What to Do Instead |
|--------------|-----------|-------------------|
| Direct container filesystem access | Duplicates backend-go, security risk | Call backend-go APIs for all file/container ops |
| Frontend-facing API | ai-python should not be browser-accessible | backend-go proxies all requests, handles auth |
| Local model inference | Massive infra complexity, not the differentiator | Use OpenRouter exclusively |
| Full event sourcing with replay | Over-engineering (OpenHands moved away from this) | Simple per-conversation async queue |
| Generic agent framework | GURU has specific patterns | Purpose-built agents with GURU-specific tools |

## Feature Dependencies

```
SSE Streaming -> System Prompt Building -> Guru-Tag Parsing -> Tool Execution
                                                                    |
                                                             Build Recovery

Session Management -> Conversation Memory -> Condensation

Phase Pipeline -> Multi-Agent Orchestration

Keyword Context Loading -> RAG / Embeddings
```

## MVP Recommendation

Prioritize (replaces Go AI service):
1. SSE streaming chat with OpenRouter
2. System prompt with full project context
3. Guru-tag parsing and command execution
4. Session management with persistence
5. Build error auto-recovery
6. Phase pipeline processing

Defer:
- **Multi-agent orchestration**: High complexity, not needed for feature parity
- **RAG/embeddings**: Current keyword matching works adequately
- **Agent memory across sessions**: Nice-to-have, not blocking user flows

## Sources

- Existing Go codebase: `llm.go` (1208 lines), `response_processor.go`, `tool_processor.go`, `context_loader.go`
- PROJECT.md requirements list
- OpenHands SDK architecture paper
