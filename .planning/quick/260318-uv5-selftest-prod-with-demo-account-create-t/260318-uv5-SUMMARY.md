# Quick Task 260318-uv5: Selftest PROD with Demo Account

**Status:** Complete
**Date:** 2026-03-18
**Type:** Operational verification (no code changes)

## Test Details

**Account:** demoaccount@beguru.ai
**Server:** 52.77.64.187 (production)
**Container:** 99076271-0a97-4e62-9b74-230353018f21 (port 10001)

## Flow Tested

Post-migration selftest verifying Backend-Go → AI-Python proxy works with real user account:

1. **Login** — `demoaccount@beguru.ai` authenticated successfully
2. **Container creation** — "Todo App" created, port 10001, status: running
3. **Chat streaming** — 36 assistant events, 5297 chars, 1 guru command (`guru-write` App.tsx), 0 errors
4. **Code generation** — Todo list app with add/complete(strikethrough)/delete, Tailwind CSS, 4707 bytes
5. **File write** — AI-Python → Backend-Go: `PUT /containers/.../files` succeeded
6. **Preview** — HTTP 200, Vite dev server accessible
7. **Chat history** — 2 messages persisted (user + assistant)

## Log Evidence

- **Backend-Go:** `[file] wrote 4707 bytes to .../src/App.tsx` — no OpenRouter/LLM references
- **AI-Python:** `POST openrouter.ai/.../chat/completions HTTP/1.1 200 OK` — handles all LLM calls

## Conclusion

Migration verified with demo account on production. Architecture separation (Go=infra, Python=AI) fully functional.
