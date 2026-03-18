---
phase: 5
slug: guru-tag-parsing-tool-execution
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-18
---

# Phase 5 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pytest 8.x with pytest-asyncio |
| **Config file** | ai-python/pyproject.toml |
| **Quick run command** | `cd ai-python && python -m pytest tests/ -x -q` |
| **Full suite command** | `cd ai-python && python -m pytest tests/ -v` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run quick command
- **After every plan wave:** Run full suite
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 5-01-01 | 01 | 1 | TOOL-01 | unit | `python -m pytest tests/test_guru_tags.py -k test_parse` | ❌ W0 | ⬜ pending |
| 5-01-02 | 01 | 1 | TOOL-02 | unit | `python -m pytest tests/test_tool_dispatcher.py` | ❌ W0 | ⬜ pending |
| 5-02-01 | 02 | 2 | TOOL-04 | integration | `python -m pytest tests/test_tool_dispatcher.py -k test_parallel` | ❌ W0 | ⬜ pending |
| 5-02-02 | 02 | 2 | TOOL-06 | integration | `python -m pytest tests/test_tool_dispatcher.py -k test_load_examples` | ❌ W0 | ⬜ pending |

---

## Wave 0 Requirements

- [ ] `ai-python/tests/test_guru_tags.py` — regex parsing tests for all 6 tags
- [ ] `ai-python/tests/test_tool_dispatcher.py` — dispatch + parallel execution tests

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Real file writes via backend-go | TOOL-02 | Requires running backend-go + container | Send chat with code request, verify files written to container |

---

## Validation Sign-Off

- [ ] All tasks have automated verify or Wave 0 dependencies
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
