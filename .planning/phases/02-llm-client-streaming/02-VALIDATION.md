---
phase: 2
slug: llm-client-streaming
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-18
---

# Phase 2 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pytest 8.x with pytest-asyncio |
| **Config file** | ai-python/pyproject.toml (pytest section) |
| **Quick run command** | `cd ai-python && python -m pytest tests/ -x -q` |
| **Full suite command** | `cd ai-python && python -m pytest tests/ -v` |
| **Estimated runtime** | ~8 seconds |

---

## Sampling Rate

- **After every task commit:** Run `cd ai-python && python -m pytest tests/ -x -q`
- **After every plan wave:** Run `cd ai-python && python -m pytest tests/ -v`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 8 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 2-01-01 | 01 | 1 | LLM-05 | unit | `python -m pytest tests/test_llm_client.py -k test_openrouter_call` | ❌ W0 | ⬜ pending |
| 2-01-02 | 01 | 1 | LLM-05 | unit | `python -m pytest tests/test_llm_client.py -k test_retry_on_rate_limit` | ❌ W0 | ⬜ pending |
| 2-02-01 | 02 | 1 | STRM-01 | integration | `python -m pytest tests/test_streaming.py -k test_sse_token_stream` | ❌ W0 | ⬜ pending |
| 2-02-02 | 02 | 1 | STRM-02 | integration | `python -m pytest tests/test_streaming.py -k test_status_events` | ❌ W0 | ⬜ pending |
| 2-02-03 | 02 | 1 | STRM-01 | integration | `python -m pytest tests/test_streaming.py -k test_disconnect_cleanup` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `ai-python/tests/test_llm_client.py` — OpenRouter client unit tests with httpx mocking
- [ ] `ai-python/tests/test_streaming.py` — SSE streaming integration tests
- [ ] `pytest-asyncio` — async test support in pyproject.toml
- [ ] `respx` — httpx mocking library in pyproject.toml

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Real OpenRouter streaming | LLM-05 | Requires API key and network | Set OPENROUTER_API_KEY, run `curl -N http://localhost:8100/chat` with test prompt |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 8s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
