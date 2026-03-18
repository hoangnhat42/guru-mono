---
phase: 8
slug: multi-agent-orchestration
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-18
---

# Phase 8 — Validation Strategy

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pytest 8.x with pytest-asyncio |
| **Quick run command** | `cd ai-python && python -m pytest tests/ -x -q` |
| **Full suite command** | `cd ai-python && python -m pytest tests/ -v` |
| **Estimated runtime** | ~20 seconds |

---

## Sampling Rate

- **After every task commit:** Quick run
- **After every plan wave:** Full suite
- **Max feedback latency:** 20 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 8-01-01 | 01 | 1 | LLM-04 | unit | `python -m pytest tests/test_agents.py -k test_model_routing` | ❌ W0 | ⬜ pending |
| 8-01-02 | 01 | 1 | AGNT-04 | unit | `python -m pytest tests/test_plugins.py` | ❌ W0 | ⬜ pending |
| 8-02-01 | 02 | 2 | AGNT-03 | integration | `python -m pytest tests/test_orchestrator.py` | ❌ W0 | ⬜ pending |

---

## Wave 0 Requirements

- [ ] `ai-python/tests/test_agents.py` — agent + model routing tests
- [ ] `ai-python/tests/test_plugins.py` — plugin registry tests
- [ ] `ai-python/tests/test_orchestrator.py` — pipeline orchestration tests

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Full PM→Architect→Engineer with real LLM | AGNT-03 | Requires OpenRouter API key | Set API key, send complex request, verify 3 agent outputs in SSE stream |

---

## Validation Sign-Off

- [ ] Feedback latency < 20s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
