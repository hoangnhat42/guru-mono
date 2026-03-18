# Architecture

**Analysis Date:** 2026-03-18

## Pattern Overview

**Overall:** React SPA with client-side routing and modular API abstraction layer

**Key Characteristics:**
- Client-side navigation using React Router v7
- Zustand-based state management for authentication
- Tiered API abstraction (auth and backend services)
- Server-Sent Events (SSE) streaming for long-running operations
- Theme context + dark/light mode support
- Glassmorphism UI components with Tailwind CSS v4

## Layers

**Presentation Layer:**
- Purpose: UI rendering and user interaction
- Location: `frontend/src/app/`, `frontend/src/pages/`, `frontend/src/components/`
- Contains: Page components, feature-specific components, reusable UI components
- Depends on: Hooks, contexts, state stores, animation libraries
- Used by: Router, main app entry point

**State Management Layer:**
- Purpose: Centralized auth state and persistence
- Location: `frontend/src/lib/auth/store.ts` (Zustand), `frontend/src/contexts/AuthContext.tsx` (Context API)
- Contains: Auth store with login/logout/refresh, user data, token management
- Depends on: Token storage utilities, auth API service
- Used by: Components, auth guards, navigation

**API Layer:**
- Purpose: Communication with backend services
- Location: `frontend/src/lib/auth/api.ts` (auth service), `frontend/src/lib/backend/api.ts` (main API)
- Contains: Typed endpoints, request/response handling, error management, token refresh logic
- Depends on: Token storage for auth headers
- Used by: State management, components

**Infrastructure Layer:**
- Purpose: Support utilities and configuration
- Location: `frontend/src/lib/` (utils, motion, auth token storage)
- Contains: Cookie-based token storage, JWT parsing, animation variants, CSS utilities
- Depends on: JS Cookie library, Framer Motion
- Used by: API services, components

## Data Flow

**Authentication Flow:**

1. User enters credentials on login page
2. `LoginForm` component calls `useAuthStore().login()`
3. `login()` action calls `authApi.login()` which sends credentials to `/auth/login`
4. Backend responds with tokens (access + refresh)
5. `tokenStorage.setTokens()` persists tokens to secure cookies
6. User data fetched via `authApi.getUser()` and stored in Zustand
7. Auth state persisted to localStorage (via Zustand persist middleware)
8. `AuthGuard` wrapper checks `isAuthenticated` flag and allows route access

**Protected Route Access:**

1. Browser requests protected route (e.g., `/projects`)
2. `AuthGuard` component checks `useAuthStore().isAuthenticated`
3. If `false`, redirect to `/login`
4. If `true`, render protected component
5. On component mount, `useAuthContext()` provides `{ isReady }` flag

**API Request Flow (with Auto-Refresh):**

1. Component needs backend data, calls function from `lib/backend/api.ts`
2. `fetchApi()` or `fetchApiWithSignal()` helper gets access token from cookie
3. Request sent with `Authorization: Bearer <token>` header
4. If response is 401:
   - Deduplication logic prevents multiple simultaneous refresh calls
   - `refreshToken()` called with refresh token
   - New tokens stored via `tokenStorage.setTokens()`
   - Original request retried with new token
5. If refresh fails, tokens cleared and user forced to re-login
6. Success responses returned to caller, errors propagated

**Streaming (SSE) Flow:**

Used for container creation and chat operations:

1. Component initiates streaming operation (e.g., `createProjectStream()`)
2. POST request sent with `stream: true` body parameter
3. Response body piped through `ReadableStream`
4. Each newline-delimited JSON message parsed:
   - Lines starting with `:` are keepalive comments — skipped
   - Lines starting with `data:` contain payload
   - Special `[DONE]` message signals completion
5. Callbacks invoked: `onLog()`, `onProgress()`, `onComplete()`, `onError()`
6. `AbortController` used for cancellation

**State Management:**
- Auth state lives in Zustand store `useAuthStore` with localStorage persistence
- Component local state managed with `useState` for UI toggles, inputs, loading states
- Theme state managed via `ThemeProvider` context with localStorage persistence
- Phase/document state fetched on-demand from backend

## Key Abstractions

**API Response Wrapper:**
- Purpose: Consistent error handling across API calls
- Examples: `AuthResponse<T>` in `lib/auth/api.ts`, `ApiResponse<T>` in `lib/backend/api.ts`
- Pattern: `{ data?: T; error?: { code: string; message: string } }` — errors are values, not exceptions

**Token Management:**
- Purpose: Secure storage and validation of JWT tokens
- Examples: `tokenStorage.getAccessToken()`, `tokenStorage.isTokenExpired()`, `tokenStorage.getUserFromToken()`
- Pattern: Singleton object with pure functions for token lifecycle

**Motion System:**
- Purpose: Reusable animation definitions for consistent UX
- Examples: `fadeInUp`, `scaleIn`, `messageUser`, `glowPulse` in `lib/motion/variants.ts`
- Pattern: Framer Motion `Variants` objects with spring/tween transitions

**Glass Components:**
- Purpose: Premium glassmorphism UI with consistent styling
- Examples: `GlassCard`, `GlassButton`, `GlassInput` in `components/ui/`
- Pattern: Forwarded refs, `cn()` utility for className merging, configurable variants

**Container Creation:**
- Purpose: Orchestrate multi-stage project scaffolding with streaming progress
- Examples: `createProjectStream()` in `lib/backend/api.ts`, `WorkspaceDashboard` status tracking
- Pattern: SSE with state machine (analyzing → planning → generating_db → ... → ready)

## Entry Points

**App Root:**
- Location: `frontend/src/main.tsx`
- Triggers: Browser page load
- Responsibilities: Initialize React root, render `App` component

**App Router:**
- Location: `frontend/src/App.tsx`
- Triggers: App component mount
- Responsibilities: Set up routing, apply theme/auth providers, define public/protected routes

**Auth Initialization:**
- Location: `frontend/src/contexts/AuthContext.tsx`
- Triggers: App mount (AuthProvider wraps router)
- Responsibilities: Call `store.initialize()` to hydrate auth state from cookies/localStorage

**Page Components:**
- Location: `frontend/src/pages/*.tsx`
- Triggers: Route match (e.g., `/chat`, `/projects`, `/projects/:containerId`)
- Responsibilities: Top-level page layout, data loading, orchestration of child components

## Error Handling

**Strategy:** Errors treated as values; explicit `error` field in response objects

**Patterns:**
- Auth API: `AuthResponse<T>` with optional `error` field containing `{ code: string; message: string }`
- Backend API: Functions throw on network errors; response errors checked manually
- 401 Handling: Auto-refresh with deduplication; clear tokens and logout if refresh fails
- Component-level: `try/catch` for async operations, `toast` notifications for user feedback
- Stream errors: `onError()` callbacks for SSE operations; `AbortError` silently ignored

## Cross-Cutting Concerns

**Logging:** `console.log/warn/error` used throughout; no centralized logger

**Validation:**
- Form validation in components (`ChatInput`, `LoginForm`, `RegisterForm`)
- File validation (type, size checks in `ChatInput`)
- JWT validation in `tokenStorage.isTokenExpired()`

**Authentication:**
- Token stored in secure cookies (httpOnly in production, Secure/SameSite flags)
- Auto-refresh on 401 before retrying request
- Token expiry checked during app initialization
- User data fetched on login and cached in Zustand

**Authorization:**
- Route-level via `AuthGuard` component
- No granular permission model (all authenticated users can access all features)

**Theming:**
- CSS variables scoped in `:root` (light) and `.dark` (dark mode)
- GURU brand colors, glass effect tokens, animations defined at theme level
- `ThemeProvider` applies `light`/`dark` class to `<html>`

---

*Architecture analysis: 2026-03-18*
