# MIGRATE: Frontend Next.js → React Vite (Bun)

## Goal
Replace `frontend/` (Next.js 16 + Node) with a React + Vite + Bun app that has **identical UI/UX** and **all latest packages**. Update `deploy.sh` to support `--backend`, `--frontend`, `--all` (default).

---

## Why Migrate

| Problem (Next.js) | Solution (React Vite) |
|---|---|
| Docker image ~900MB (Node + Next build) | ~200MB (Bun + Vite static) |
| Build time ~2–3 min | Build time ~20s |
| Rewrites baked at **build time** → `BACKEND_INTERNAL_URL` as build-arg | Runtime env var in Nginx config |
| App Router server components complicate pure-client logic | Pure SPA — all client, no confusion |
| `next dev` + `next build` = slow feedback loop | `vite dev` instant HMR |

---

## New Stack

| Layer | Package | Version |
|---|---|---|
| Runtime | `bun` | latest (`oven/bun:1`) |
| Bundler | `vite` | `^6` |
| Framework | `react` + `react-dom` | `^19` |
| Routing | `react-router-dom` | `^7` |
| TypeScript | `typescript` | `^5` |
| Styling | `tailwindcss` + `@tailwindcss/vite` | `^4` |
| State | `zustand` | `^5` |
| Auth helpers | `jose` + `js-cookie` | latest |
| Animations | `framer-motion` | `^12` |
| Icons | `lucide-react` + `react-icons` | latest |
| Notifications | `sonner` (replaces react-hot-toast) | latest |
| Editor | `@monaco-editor/react` | `^4` |
| Utils | `clsx` + `tailwind-merge` | latest |
| Excel | `xlsx` | `^0.18` |

> **`react-hot-toast` → `sonner`**: sonner is actively maintained, ships smaller, better Tailwind integration.

---

## Route Mapping (Next.js App Router → React Router v7)

| Next.js Route | React Router Path | Component |
|---|---|---|
| `src/app/page.tsx` (redirect → /chat) | `/` → `<Navigate to="/chat">` | - |
| `src/app/chat/page.tsx` | `/chat` | `src/pages/ChatPage.tsx` |
| `src/app/login/page.tsx` | `/login` | `src/pages/LoginPage.tsx` |
| `src/app/register/page.tsx` | `/register` | `src/pages/RegisterPage.tsx` |
| `src/app/profile/page.tsx` | `/profile` | `src/pages/ProfilePage.tsx` |
| `src/app/projects/page.tsx` | `/projects` | `src/pages/ProjectsPage.tsx` |
| `src/app/projects/[containerId]/page.tsx` | `/projects/:containerId` | `src/pages/ProjectDetailPage.tsx` |
| `src/app/deployments/page.tsx` | `/deployments` | `src/pages/DeploymentsPage.tsx` |
| `src/app/create/*` | `/create` | `src/pages/CreatePage.tsx` |
| `src/app/editor/*` | `/editor` | `src/pages/EditorPage.tsx` |

---

## API Proxy Strategy

Next.js had `next.config.ts` rewrites at build time:
```
/api/backend/:path*  →  ${BACKEND_INTERNAL_URL}/:path*
/containers/:path*   →  ${BACKEND_INTERNAL_URL}/containers/:path*
```

### New approach: Vite dev proxy + Nginx for production

**Dev** (`vite.config.ts` server.proxy):
```typescript
proxy: {
  '/api/backend': {
    target: process.env.BACKEND_URL ?? 'http://localhost:9933',
    rewrite: (p) => p.replace(/^\/api\/backend/, ''),
    changeOrigin: true,
  },
  '/containers': {
    target: process.env.BACKEND_URL ?? 'http://localhost:9933',
    changeOrigin: true,
  },
}
```

**Production** (`frontend/nginx.conf`):
```nginx
location /api/backend/ {
    proxy_pass http://guru-ai-be:9933/;
}
location /containers/ {
    proxy_pass http://guru-ai-be:9933/containers/;
}
location / {
    try_files $uri $uri/ /index.html;
}
```

No build-time env var needed — Nginx resolves at runtime using Docker service name.

---

## File Structure (new `frontend/`)

```
frontend/
├── index.html
├── vite.config.ts
├── tsconfig.json
├── package.json                    # bun
├── nginx.conf                      # production server
├── Dockerfile                      # multi-stage: bun build → nginx serve
├── .env.local.example
└── src/
    ├── main.tsx                    # ReactDOM.createRoot entry
    ├── App.tsx                     # BrowserRouter + Routes + AuthGuard
    ├── app/
    │   └── globals.css             # copy as-is from Next.js
    ├── pages/
    │   ├── ChatPage.tsx
    │   ├── LoginPage.tsx
    │   ├── RegisterPage.tsx
    │   ├── ProfilePage.tsx
    │   ├── ProjectsPage.tsx
    │   ├── ProjectDetailPage.tsx
    │   ├── DeploymentsPage.tsx
    │   ├── CreatePage.tsx
    │   └── EditorPage.tsx
    ├── components/                 # copy as-is — no Next.js imports
    │   ├── auth/
    │   ├── layout/
    │   └── ui/
    ├── contexts/
    │   └── AuthContext.tsx         # remove Next.js router → react-router
    ├── hooks/
    │   └── useAuth.ts              # replace next/navigation → react-router
    ├── lib/
    │   ├── auth/
    │   │   ├── api.ts              # no changes needed
    │   │   ├── store.ts            # no changes needed
    │   │   └── token.ts            # no changes needed
    │   ├── backend/
    │   │   └── api.ts              # change API_BASE_URL (see below)
    │   ├── motion/                 # copy as-is
    │   ├── excel.ts                # copy as-is
    │   └── utils.ts                # copy as-is
    └── proxy.ts                    # DELETE — replaced by vite.config proxy
```

---

## Code Changes Required

### 1. `next/navigation` → `react-router-dom`

Find/replace across all files:

| Next.js | React Router |
|---|---|
| `import { useRouter } from 'next/navigation'` | `import { useNavigate } from 'react-router-dom'` |
| `const router = useRouter()` | `const navigate = useNavigate()` |
| `router.push('/path')` | `navigate('/path')` |
| `router.replace('/path')` | `navigate('/path', { replace: true })` |
| `import { useParams } from 'next/navigation'` | `import { useParams } from 'react-router-dom'` |
| `import { usePathname } from 'next/navigation'` | `import { useLocation } from 'react-router-dom'` |
| `usePathname()` | `useLocation().pathname` |
| `import Link from 'next/link'` | `import { Link } from 'react-router-dom'` |

### 2. API Base URL

```typescript
// src/lib/backend/api.ts — BEFORE
const API_BASE_URL = process.env.NEXT_PUBLIC_BACKEND_API_URL || "/api/backend"

// AFTER
const API_BASE_URL = import.meta.env.VITE_BACKEND_API_URL || "/api/backend"
```

`/api/backend` still works via Nginx proxy in prod, Vite proxy in dev — no URL change needed.

### 3. Auth Store env vars

```typescript
// BEFORE (Next.js)
process.env.NEXT_PUBLIC_TENANT_ID

// AFTER (Vite)
import.meta.env.VITE_TENANT_ID
```

### 4. `AuthGuard` — remove Next.js redirect

```typescript
// BEFORE
import { useRouter } from 'next/navigation'
router.push('/login')

// AFTER
import { Navigate } from 'react-router-dom'
if (!isAuthenticated) return <Navigate to="/login" replace />
```

### 5. `'use client'` directives — DELETE all

Every `'use client'` at the top of files → remove. All components are client-side by default in Vite.

### 6. `theme-provider.tsx` — no changes (pure React context, no Next.js dependency)

### 7. Cookie security

```typescript
// src/lib/auth/token.ts — BEFORE
secure: process.env.NODE_ENV === 'production'

// AFTER
secure: import.meta.env.PROD
```

---

## Dockerfile (new)

```dockerfile
# Stage 1: Build
FROM oven/bun:1 AS builder
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

# Stage 2: Serve with Nginx
FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 3000
CMD ["nginx", "-g", "daemon off;"]
```

### `nginx.conf`

```nginx
server {
    listen 3000;

    location /api/backend/ {
        proxy_pass http://guru-ai-be:9933/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }

    location /containers/ {
        proxy_pass http://guru-ai-be:9933/containers/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_buffering off;
        proxy_read_timeout 300s;
        # SSE support
        proxy_set_header Connection '';
        proxy_http_version 1.1;
        chunked_transfer_encoding on;
    }

    location / {
        root /usr/share/nginx/html;
        try_files $uri $uri/ /index.html;
    }
}
```

> **SSE important**: `/containers/` needs `proxy_buffering off` and `chunked_transfer_encoding on` for streaming (project creation, chat messages).

---

## deploy.sh Changes

Add flag parsing at the top:

```bash
# Default: deploy everything
DEPLOY_BACKEND=false
DEPLOY_FRONTEND=false

if [ $# -eq 0 ]; then
  DEPLOY_BACKEND=true
  DEPLOY_FRONTEND=true
else
  for arg in "$@"; do
    case $arg in
      --backend) DEPLOY_BACKEND=true ;;
      --frontend) DEPLOY_FRONTEND=true ;;
      --all) DEPLOY_BACKEND=true; DEPLOY_FRONTEND=true ;;
    esac
  done
fi
```

Build steps become conditional:
```bash
# Step: Build guru-sandbox (only if backend)
if $DEPLOY_BACKEND; then
  docker build -t guru-sandbox:latest ./backend/docker/guru-sandbox/
fi

# Step: Build Backend
if $DEPLOY_BACKEND; then
  docker build -t guru-ai-be:latest ./backend
fi

# Step: Build Frontend (now Vite + Nginx, no build-args needed)
if $DEPLOY_FRONTEND; then
  docker build -t guru-ai-fe:latest ./frontend
fi
```

Remove `--build-arg NEXT_PUBLIC_BACKEND_API_URL` and `--build-arg BACKEND_INTERNAL_URL` from frontend build — Nginx resolves at runtime.

---

## Implementation Steps

### Phase 1 — Scaffold new Vite app (in-place replacement)
1. Delete `frontend/` contents except `src/` (keep as reference)
2. `bun create vite frontend --template react-ts`
3. Install all deps via `bun add`
4. Copy `globals.css` → `src/app/globals.css`, import in `main.tsx`
5. Copy `tailwind.css` config approach → `vite.config.ts` with `@tailwindcss/vite` plugin

### Phase 2 — Migrate components
1. Copy `src/components/` as-is
2. Remove all `'use client'` directives
3. Fix imports: `next/navigation` → `react-router-dom`, `next/link` → react-router

### Phase 3 — Migrate lib/
1. Copy `src/lib/` as-is
2. Fix `process.env.NEXT_PUBLIC_*` → `import.meta.env.VITE_*`
3. Fix `process.env.NODE_ENV` → `import.meta.env.PROD`

### Phase 4 — Build pages & routing
1. Create `src/App.tsx` with `BrowserRouter` + all routes
2. Wrap routes with `AuthGuard` (convert to `<Navigate>` redirect)
3. Create page files (thin wrappers over existing components)

### Phase 5 — Vite config + proxy
1. Write `vite.config.ts` with proxy rules
2. Write `nginx.conf`
3. Write new `Dockerfile`

### Phase 6 — Deploy
1. Update `deploy.sh` with flags + Nginx build (no build args)
2. Run `./deploy.sh --frontend`
3. Verify all routes, auth flow, SSE streaming

---

## Risk & Gotchas

| Risk | Mitigation |
|---|---|
| SSE streaming (`/containers/create`, `/chat/.../messages`) broken through Nginx | `proxy_buffering off` + `chunked_transfer_encoding on` in nginx.conf |
| Auth cookies: `secure` flag breaks on HTTP | `import.meta.env.PROD` instead of `process.env.NODE_ENV` |
| `useParams` type — Next.js params are `Promise<{}>` in Next 15+, React Router is sync | Just use `const { containerId } = useParams()` directly |
| Monaco editor lazy load | Already using `@monaco-editor/react` which handles this |
| `framer-motion` v12 — no breaking changes from v11 | No changes needed |
| `react-hot-toast` calls replaced by `sonner` | Global `<Toaster />` in `App.tsx`; replace `toast()` calls |
