# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Structure

The Next.js app lives inside `frontend/`. All source code is under `frontend/src/`.

## Commands

All commands run from the `frontend/` directory:

```bash
npm run dev      # Start dev server on port 3399
npm run build    # Production build
npm run lint     # Run ESLint
```

There are no tests configured.

**Docker / Deployment (from repo root):**
```bash
./deploy.sh
```

## Environment Variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `NEXT_PUBLIC_BACKEND_API_URL` | `/api/backend` | Backend API base URL |
| `NEXT_PUBLIC_TENANT_ID` | `00000000-0000-0000-0000-000000000001` | Tenant ID for auth headers |
| `BACKEND_INTERNAL_URL` | `http://localhost:9933` | Internal URL used by Next.js rewrites |

## Architecture

### App Purpose
GURU is an AI-powered full-stack development platform. Users can create containerized applications via AI chat, manage container deployments, and edit code in a built-in IDE.

### Routing (Next.js App Router)
- `/` → redirects to `/chat`
- `/chat` — Ask GURU (top-level AI chat without a project)
- `/projects` — Dashboard of all user containers
- `/projects/[containerId]` — Per-project view with embedded chat + live preview
- `/deployments` — Deployment monitoring
- `/editor` — Standalone code editor
- `/login`, `/register`, `/profile` — Auth pages

### State Management
Auth state lives in a **Zustand store** at `src/lib/auth/store.ts` (`useAuthStore`), persisted to localStorage. The store handles login, register, logout, token refresh, and user hydration on app init.

`AuthContext` (`src/contexts/AuthContext.tsx`) wraps the app and calls `store.initialize()` on mount. Use `useAuthContext()` to get `{ isReady }` and `useAuthStore()` for auth state/actions.

### API Layer
- **Auth API:** `src/lib/auth/api.ts` — login, register, logout, token refresh, user CRUD
- **Backend API:** `src/lib/backend/api.ts` — containers, deployments, chat

All backend requests include `Authorization: Bearer <accessToken>` and `X-Tenant-ID` headers. On 401, the client auto-attempts a token refresh; if that fails, it forces logout.

### Streaming (SSE)
Both container creation and chat use Server-Sent Events via `fetch` + `ReadableStream`. Key conventions:
- Lines starting with `:` are keepalive comments — skip them
- The stream ends with a `[DONE]` event in the data payload
- `AbortController` is used for cancellation

### UI System
- **Tailwind CSS v4** with CSS variables for theming (`--guru-accent`, `--glass-bg`, etc.)
- Glass morphism components: `GlassCard`, `GlassButton`, `GlassInput` in `src/components/ui/`
- Dark/light/system theme via `ThemeProvider` (`src/components/theme-provider.tsx`)
- Animations via **Framer Motion**; reusable variants in `src/lib/motion/variants.ts`

### Path Alias
`@/*` maps to `frontend/src/*` (configured in `tsconfig.json`).

## Known Quirks
- The auth API uses `passWord` (capital W) in request payloads — not a typo.
- The dev server runs on port **3399** (not the default 3000).
- Next.js rewrites proxy `/api/backend/*` and `/containers/*` to the backend service, so frontend code never calls the backend host directly.
