---
phase: 6
slug: session-memory-management
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-18
---

# Phase 6 — Validation Strategy

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pytest 8.x with pytest-asyncio |
| **Quick run command** | `cd ai-python && python -m pytest tests/ -x -q` |
| **Full suite command** | `cd ai-python && python -m pytest tests/ -v` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Quick run
- **After every plan wave:** Full suite
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 6-01-01 | 01 | 1 | AGNT-02 | unit | `python -m pytest tests/test_session.py -k test_lru` | ❌ W0 | ⬜ pending |
| 6-01-02 | 01 | 1 | AGNT-02 | unit | `python -m pytest tests/test_session.py -k test_db` | ❌ W0 | ⬜ pending |
| 6-02-01 | 02 | 2 | LLM-03 | unit | `python -m pytest tests/test_condenser.py` | ❌ W0 | ⬜ pending |

---

## Wave 0 Requirements

- [ ] `ai-python/tests/test_session.py` — session manager tests
- [ ] `ai-python/tests/test_condenser.py` — condensation tests
- [ ] `asyncpg`, `tiktoken` — dependencies in pyproject.toml

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| DB persistence across restart | AGNT-02 | Requires PostgreSQL | docker-compose up, chat, restart ai-python, verify history |

---

## Validation Sign-Off

- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
