# Quick Task 260318-vr3: Fix Document Knowledge Retrieval

**Status:** Complete
**Date:** 2026-03-18
**Commit:** 2886acb

## Root Cause

**Response format mismatch** between Backend-Go and AI-Python client.

Backend-Go returns field-specific keys at top level:
- `{"success": true, "fileTree": [...]}`
- `{"success": true, "documents": [...]}`
- `{"success": true, "phases": [...]}`
- `{"success": true, "content": "..."}`

AI-Python client was reading `resp.json().get("data", [])` for all endpoints, which always returned empty defaults because `"data"` key doesn't exist.

**Secondary issue:** Context builder read `doc.get("content")` but Backend-Go returns `"contentText"`.

## Files Changed

- `ai-python/src/clients/backend_go.py` — Fixed 5 getter methods to read correct response keys
- `ai-python/src/prompts/context_builder.py` — Fixed `_build_knowledge_base_string` to read `contentText` and include document names
- `ai-python/tests/test_backend_go_client.py` — Updated all test mocks to match real Backend-Go response format

## Verification

Deployed to production and tested:
1. Uploaded `test_requirements.md` document
2. Asked AI "What requirements are listed in my uploaded document?"
3. AI correctly identified all 5 requirements from the document
4. AI-Python logs confirmed documents are now fetched from Backend-Go
