# Retrospective

Living document tracking lessons learned across milestones.

---

## Milestone: v1.0 — MVP

**Shipped:** 2026-03-18
**Phases:** 9 | **Plans:** 24

### What Was Built
- FastAPI AI service with Docker integration and structured logging
- OpenRouter LLM client with SSE streaming and auto-retry
- SSE event contract matching Go backend (zero frontend changes)
- Context-aware prompts with file tree, project contents, keyword triggers
- Guru-tag parsing and tool execution with parallel writes
- Session memory with DB persistence and LLM condensation
- Build error auto-recovery and multi-phase pipeline
- Multi-agent orchestration (PM → Architect → Engineer)
- Docker sandbox for isolated code execution
- Knowledge base with pgvector RAG and agent memory persistence

### What Worked
- Phase-by-phase migration from Go preserved existing frontend behavior
- Wave-based parallel execution (e.g., sandbox + knowledge foundation in parallel)
- Stdlib dataclasses for internal types kept things lightweight
- Existing asyncpg pool reused across sessions, knowledge, and memory stores
- Per-agent model routing enabled cost-effective multi-agent pipeline

### What Was Inefficient
- Some roadmap plan checkboxes not auto-updated (manual fix needed)
- Phase 9 skipped research — could have identified pgvector setup earlier

### Patterns Established
- ToolPlugin ABC for extensible agent capabilities
- Optional constructor params (None default) for backward-compatible enhancement
- Fire-and-forget DB persistence with structured error logging
- TTLCache for context caching, asyncio.Queue with None sentinel for streams

### Key Lessons
- SSE contract parity requires exact field name matching — test against Go output early
- Build recovery must re-invalidate context cache after fixing errors
- Phase tags can exist without guru-write commands — handle outside has_commands block

---

## Cross-Milestone Trends

| Metric | v1.0 |
|--------|------|
| Phases | 9 |
| Plans | 24 |
| Source LOC | 4,368 |
| Test LOC | 5,335 |
| Feat commits | 45 |
