---
phase: quick
plan: 260319-fu3
subsystem: ai-pipeline
tags: [optimization, performance, sse, context-filtering]
dependency_graph:
  requires: []
  provides: [refresh-preview-sse, per-agent-context, build-error-cache]
  affects: [ai-python, frontend-react]
tech_stack:
  added: []
  patterns: [per-agent-context-filtering, build-error-caching, sse-refresh-signal, guru-tag-presence-check]
key_files:
  created: []
  modified:
    - ai-python/src/prompts/constants.py
    - ai-python/src/config.py
    - ai-python/src/main.py
    - ai-python/src/agents/orchestrator.py
    - ai-python/src/tools/executor.py
    - ai-python/src/recovery/build_checker.py
    - ai-python/src/events/types.py
    - ai-python/src/llm/pipeline.py
    - frontend-react/src/app/projects/components/WorkspaceDashboard.tsx
decisions:
  - Context cache TTL raised to 300s because write-based invalidation already handles freshness
  - Condenser model defaults to empty string, falls back to active model at instantiation time
  - Per-agent context filtering uses string splitting on section delimiters (no regex needed)
  - Build error cache keeps last 3 errors per container, injects on retry to avoid circular fixes
  - refresh_preview SSE event triggers immediate preview reload without waiting for done event
  - Guru-tag presence check avoids running 10+ regex patterns on pure-text responses
metrics:
  duration: 3min
  completed: 2026-03-19T04:30:12Z
  tasks_completed: 3
  tasks_total: 3
  files_modified: 9
---

# Quick Task 260319-fu3: Implement 7 AI Pipeline Optimizations Summary

7 optimizations across ai-python service and frontend: 300s context cache TTL with write-invalidation, condenser model aligned to active model, per-agent context filtering (PM/architect/engineer), frontend-first write ordering, build error caching for smarter retries, refresh_preview SSE signal for instant preview reload, guru-tag presence check to skip expensive regex on pure-text responses.

## Completed Tasks

| # | Task | Commit | Key Changes |
|---|------|--------|-------------|
| 1 | Context cache TTL + condenser model + per-agent filtering | 579ca77 | TTL 30s->300s, condenser defaults to active model, _filter_context_for_agent method |
| 2 | Batch writes sorting + build error caching | 68e9ca9 | Frontend-first write order, _error_cache with last 3 errors injected on retry |
| 3 | Preview auto-refresh SSE + parser optimization | 3ba623a | REFRESH_PREVIEW event type, frontend handler, has_guru_tags quick check |

## Optimizations Implemented

1. **Streaming parser optimization** - Quick `<guru-` presence check before running 10+ regex patterns (pipeline.py, orchestrator.py)
2. **Batch writes + sort order** - Frontend files written before backend for faster HMR pickup (executor.py)
3. **Context cache TTL** - 300s with write-based invalidation already handling freshness (constants.py)
4. **Condenser model alignment** - Defaults to empty string, falls back to active model at instantiation (config.py, main.py)
5. **Build error caching** - Last 3 errors per container injected into LLM prompt on retry (build_checker.py)
6. **Preview auto-refresh** - New SSE signal emitted after file writes triggers immediate reload (events/types.py, pipeline.py, orchestrator.py, WorkspaceDashboard.tsx)
7. **Per-agent context filtering** - PM gets phase/knowledge only, architect adds file tree/status, engineer gets full context (orchestrator.py)

## Deviations from Plan

None - plan executed exactly as written.
