# External Integrations

**Analysis Date:** 2026-03-18

## APIs & External Services

**Backend Service:**
- Backend API - Container management, chat, and deployment operations
  - SDK/Client: Native `fetch` API with custom wrapper
  - Base URL: `VITE_BACKEND_API_URL` environment variable
  - Default: `/api/backend` (proxied via Vite dev server)
  - Production: Proxied through reverse proxy

**Authentication Service:**
- Auth API - User authentication and token management
  - SDK/Client: Native `fetch` API (`src/lib/auth/api.ts`)
  - Endpoints: Register, login, logout, token refresh, user retrieval
  - Base URL: `VITE_BACKEND_API_URL` (same backend service)

## Data Storage

**Databases:**
- No direct database access from frontend
- All persistence handled by backend service via API

**File Storage:**
- Document uploads to backend: `POST /containers/{containerId}/documents`
- FormData-based multipart uploads with Bearer token auth
- Files: `src/lib/backend/api.ts` - `uploadDocument()` function

**Caching:**
- Browser-based only: localStorage for auth persistence
- Token storage via js-cookie: `src/lib/auth/token.ts`
  - Access token expiry: 7 days
  - Refresh token expiry: 15 days
  - Secure cookies with SameSite=lax

## Authentication & Identity

**Auth Provider:**
- Custom backend service
- Implementation approach: JWT-based token authentication
  - Access tokens stored in secure cookies
  - Refresh token rotation pattern
  - Auto-refresh on 401 with retry logic
  - X-Tenant-ID header for multi-tenancy support

**Token Management:**
- Service: `src/lib/auth/token.ts` (`tokenStorage` object)
- JWT parsing via `jose` library for validation
- Automatic token refresh before expiration (5-minute buffer)
- Provider enum: `OAUTH_PROVIDER_MAIL` for email/password auth

## Monitoring & Observability

**Error Tracking:**
- Not detected - errors logged to console only

**Logs:**
- Browser console logging only (development)
- Server-side logging at backend service

## CI/CD & Deployment

**Hosting:**
- Frontend served as static assets from Vite build
- Reverse proxy required for `/api/backend/*` and `/containers/*` endpoints

**CI Pipeline:**
- Not detected - no CI configuration found

## Environment Configuration

**Required env vars:**
- `VITE_BACKEND_API_URL` - Backend API base URL (default: `/api/backend`)

**Optional env vars:**
- `VITE_TENANT_ID` - Multi-tenant identifier (default: `00000000-0000-0000-0000-000000000001`)

**Secrets location:**
- Tokens stored in secure cookies (managed by `js-cookie`)
- No credential files checked into repository
- Environment variables passed via `.env.local` or deployment platform

## Webhooks & Callbacks

**Incoming:**
- Not applicable - frontend is client-side only

**Outgoing:**
- Server-Sent Events (SSE) for streaming:
  - Container creation: `POST /containers/create` with `stream: true`
  - Chat messages: `POST /chat/{containerId}/messages` with `stream: true`
  - Both use `fetch` + `ReadableStream` pattern with `AbortController`
  - Lines starting with `:` are SSE keepalive comments (skipped)
  - Streams terminate with `[DONE]` event in data payload

## API Request/Response Pattern

**Headers:**
- `Content-Type: application/json`
- `Authorization: Bearer {accessToken}` (when authenticated)
- `X-Tenant-ID: {tenantId}` (for auth requests)

**Response Format:**
- Auth API: `{ error?: { code, message } } | { data: T }`
- Backend API: `{ success: boolean; data?: T; error?: string }`

**Authentication Flow:**
1. Register or login to get access/refresh tokens
2. Tokens stored in secure cookies
3. All subsequent requests include Bearer token
4. On 401 response: auto-refresh token and retry request
5. If refresh fails: clear cookies and force logout

**Streaming Format (SSE):**
- Line-delimited JSON events prefixed with `data: `
- Comment lines starting with `:` are keepalive signals
- Final event: `data: [DONE]` indicates stream completion
- Implementations: `src/lib/backend/api.ts` - `createProjectStream()`, `sendChatMessageStream()`

---

*Integration audit: 2026-03-18*
