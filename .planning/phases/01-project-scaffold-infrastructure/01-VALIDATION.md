---
phase: 1
slug: project-scaffold-infrastructure
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-18
---

# Phase 1 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pytest 8.x |
| **Config file** | ai-python/pyproject.toml (pytest section) |
| **Quick run command** | `cd ai-python && python -m pytest tests/ -x -q` |
| **Full suite command** | `cd ai-python && python -m pytest tests/ -v` |
| **Estimated runtime** | ~5 seconds |

---

## Sampling Rate

- **After every task commit:** Run `cd ai-python && python -m pytest tests/ -x -q`
- **After every plan wave:** Run `cd ai-python && python -m pytest tests/ -v`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 5 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 1-01-01 | 01 | 1 | INFR-02 | integration | `python -m pytest tests/test_app.py -k test_async_handlers` | ❌ W0 | ⬜ pending |
| 1-01-02 | 01 | 1 | INFR-03 | unit | `python -m pytest tests/test_models.py -k test_pydantic_validation` | ❌ W0 | ⬜ pending |
| 1-01-03 | 01 | 1 | INFR-04 | integration | `python -m pytest tests/test_health.py -k test_health_endpoint` | ❌ W0 | ⬜ pending |
| 1-01-04 | 01 | 1 | INFR-05 | unit | `python -m pytest tests/test_logging.py -k test_structured_json` | ❌ W0 | ⬜ pending |
| 1-01-05 | 01 | 1 | INFR-01 | integration | `docker-compose up -d ai-python && curl -s http://localhost:8100/health` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `ai-python/tests/conftest.py` — shared fixtures (FastAPI test client)
- [ ] `ai-python/tests/test_app.py` — app factory and async handler tests
- [ ] `ai-python/tests/test_models.py` — Pydantic model validation tests
- [ ] `ai-python/tests/test_health.py` — health endpoint tests
- [ ] `ai-python/tests/test_logging.py` — structured logging tests
- [ ] `pytest` + `httpx` — install test dependencies in pyproject.toml

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| docker-compose networking | INFR-01 | Requires running Docker daemon | Run `docker-compose up`, verify ai-python can reach backend-go via service name |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 5s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
