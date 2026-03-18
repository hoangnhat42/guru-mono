---
phase: 7
slug: build-recovery-phase-pipeline
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-18
---

# Phase 7 — Validation Strategy

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pytest 8.x with pytest-asyncio |
| **Quick run command** | `cd ai-python && python -m pytest tests/ -x -q` |
| **Full suite command** | `cd ai-python && python -m pytest tests/ -v` |
| **Estimated runtime** | ~18 seconds |

---

## Sampling Rate

- **After every task commit:** Quick run
- **After every plan wave:** Full suite
- **Max feedback latency:** 18 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 7-01-01 | 01 | 1 | TOOL-03 | unit | `python -m pytest tests/test_build_recovery.py` | ❌ W0 | ⬜ pending |
| 7-02-01 | 02 | 1 | AGNT-01 | unit | `python -m pytest tests/test_phase_pipeline.py` | ❌ W0 | ⬜ pending |

---

## Wave 0 Requirements

- [ ] `ai-python/tests/test_build_recovery.py` — retry loop tests
- [ ] `ai-python/tests/test_phase_pipeline.py` — phase tag + state transition tests

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Real build retry with Go backend | TOOL-03 | Requires running container with Go code | Send code request with intentional error, verify auto-fix |
| Phase advancement via backend-go | AGNT-01 | Requires running backend-go | Trigger guru-phase-complete, verify phase_update event |

---

## Validation Sign-Off

- [ ] Feedback latency < 18s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
