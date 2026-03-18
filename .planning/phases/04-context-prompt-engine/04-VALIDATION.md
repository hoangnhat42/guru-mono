---
phase: 4
slug: context-prompt-engine
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-18
---

# Phase 4 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pytest 8.x with pytest-asyncio |
| **Config file** | ai-python/pyproject.toml |
| **Quick run command** | `cd ai-python && python -m pytest tests/ -x -q` |
| **Full suite command** | `cd ai-python && python -m pytest tests/ -v` |
| **Estimated runtime** | ~12 seconds |

---

## Sampling Rate

- **After every task commit:** Run quick command
- **After every plan wave:** Run full suite
- **Max feedback latency:** 12 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 4-01-01 | 01 | 1 | LLM-01 | unit | `python -m pytest tests/test_context.py -k test_backend_client` | ❌ W0 | ⬜ pending |
| 4-01-02 | 01 | 1 | LLM-02 | unit | `python -m pytest tests/test_context.py -k test_cache_ttl` | ❌ W0 | ⬜ pending |
| 4-02-01 | 02 | 2 | LLM-06 | unit | `python -m pytest tests/test_context.py -k test_keyword_trigger` | ❌ W0 | ⬜ pending |
| 4-02-02 | 02 | 2 | LLM-01 | integration | `python -m pytest tests/test_context.py -k test_prompt_assembly` | ❌ W0 | ⬜ pending |

---

## Wave 0 Requirements

- [ ] `ai-python/tests/test_context.py` — context engine tests
- [ ] `cachetools` — TTL cache dependency in pyproject.toml

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Backend-go data fetching | LLM-01 | Requires running backend-go | Start full stack, send chat, verify system prompt contains file tree |

---

## Validation Sign-Off

- [ ] All tasks have automated verify or Wave 0 dependencies
- [ ] Feedback latency < 12s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
