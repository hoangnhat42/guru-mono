---
phase: 3
slug: sse-contract-api-gateway
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-18
---

# Phase 3 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pytest 8.x with pytest-asyncio |
| **Config file** | ai-python/pyproject.toml (pytest section) |
| **Quick run command** | `cd ai-python && python -m pytest tests/ -x -q` |
| **Full suite command** | `cd ai-python && python -m pytest tests/ -v` |
| **Estimated runtime** | ~10 seconds |

---

## Sampling Rate

- **After every task commit:** Run `cd ai-python && python -m pytest tests/ -x -q`
- **After every plan wave:** Run `cd ai-python && python -m pytest tests/ -v`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 10 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 3-01-01 | 01 | 1 | STRM-05 | unit | `python -m pytest tests/test_sse_contract.py` | ❌ W0 | ⬜ pending |
| 3-01-02 | 01 | 1 | STRM-03 | integration | `python -m pytest tests/test_api_gateway.py` | ❌ W0 | ⬜ pending |
| 3-02-01 | 02 | 2 | STRM-04 | integration | `python -m pytest tests/test_websocket.py` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `ai-python/tests/test_sse_contract.py` — SSE event format validation tests
- [ ] `ai-python/tests/test_api_gateway.py` — API gateway integration tests
- [ ] `ai-python/tests/test_websocket.py` — WebSocket endpoint tests

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Frontend receives identical payloads | STRM-05 | Requires running full stack | Start docker-compose, send chat request via frontend, compare SSE events with Go path |
| Backend-go proxy relay | STRM-03 | Requires running Go service | Start backend-go with USE_AI_PYTHON=true, verify SSE passthrough |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 10s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
