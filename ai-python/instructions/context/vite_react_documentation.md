# Vite + React Documentation

## Key Differences from Next.js

| Feature | Next.js (old) | React Vite (new) |
|---|---|---|
| Entry point | `src/app/page.tsx` | `src/App.tsx` |
| Routing | File-based App Router | `react-router-dom` v7 |
| Server Components | Yes | No — all client-side |
| API Routes | `src/app/api/` | `backend/main.go` |
| Env vars | `process.env.NEXT_PUBLIC_*` | `import.meta.env.VITE_*` |
| Build output | `.next/` | `dist/` |
| Dev lock file | `.next/dev/lock` | `node_modules/.vite/` |

---

## Environment Variables

```typescript
// ✅ Correct in Vite frontend
const apiUrl = import.meta.env.VITE_API_URL
const isDev = import.meta.env.DEV        // boolean
const isProd = import.meta.env.PROD      // boolean
const mode = import.meta.env.MODE        // 'development' | 'production'

// ❌ NEVER use in frontend
process.env.NEXT_PUBLIC_*   // Next.js only
process.env.NODE_ENV        // not available in Vite browser context
```

Vite exposes only `VITE_*` prefixed variables from `.env.local` to the browser. Platform-managed variables (PORT, BACKEND_PORT) are only available to the Node.js build process, not in browser code.

---

## Project Entry Flow

```
index.html
  └── <script src="/src/main.tsx">
        └── src/main.tsx
              ReactDOM.createRoot(document.getElementById('root')!)
                .render(<React.StrictMode><App /></React.StrictMode>)
                        └── src/App.tsx  ← YOUR CODE STARTS HERE
```

The preview iframe always loads `/` → `index.html` → `App.tsx`.

---

## React Router v7 Patterns

```tsx
// src/router.tsx — route definitions using createBrowserRouter
import { createBrowserRouter, Navigate } from 'react-router-dom'

export const router = createBrowserRouter([
  { path: '/', element: <HomePage /> },
  { path: '/dashboard', element: <Dashboard /> },
  { path: '/items/:id', element: <ItemDetail /> },
  { path: '*', element: <Navigate to="/" replace /> },
], {
  basename: import.meta.env.BASE_URL,
})

// src/App.tsx — just renders the RouterProvider
import { RouterProvider } from 'react-router-dom'
import { router } from '@/router'

export default function App() {
  return <RouterProvider router={router} />
}

// Navigation
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom'
const navigate = useNavigate()
navigate('/dashboard')                  // programmatic navigation
navigate('/items/' + id)
const { id } = useParams<{ id: string }>()  // URL params
const { pathname, search } = useLocation()   // current URL
```

---

**Routing:** Vite sets `import.meta.env.BASE_URL` to the `base` value from vite.config.ts. Always pass `{ basename: import.meta.env.BASE_URL }` as the second argument to `createBrowserRouter` so React Router matches routes correctly under the proxy prefix.

**CRITICAL — Navigation:** The app runs inside an iframe. NEVER use `<a href="/path">` or `window.location` for internal navigation — this escapes the proxy prefix and breaks the preview. ALWAYS use React Router's `<Link to="/path">` or `useNavigate()` which respect the basename automatically.

## API Calls — Use the axios instance from `src/lib/api.ts`

The platform runs each project behind a proxy at `/containers/{id}/preview/`. The platform injects `VITE_API_BASE=/containers/{id}/preview` into `.env.local` automatically.

There are two distinct env vars:
- **`VITE_API_BASE`** — platform-injected proxy prefix (e.g., `/containers/{id}/preview`). Used by the axios instance as `baseURL`.
- **`VITE_API_BASE_URL`** — backend API URL for local dev (e.g., `http://localhost:8000`). Used in `vite.config.ts` proxy target.

The pre-configured axios instance in `src/lib/api.ts` reads `VITE_API_BASE_URL` as its `baseURL` (falling back to `/api`), so you never need to manually prefix API calls.

**Use the axios instance:**
```typescript
import api from '@/lib/api'

api.get('/api/items')     // ✅ axios handles the VITE_API_BASE prefix automatically
api.post('/api/items', { name: 'New' })  // ✅ no manual prefix needed

// ❌ WRONG — do not use raw fetch without the base URL
fetch('/api/items')       // resolves to platform origin → 404
```

**For SSE streaming (axios does not support streaming):**
```typescript
const API_BASE = import.meta.env.VITE_API_BASE ?? ''
const response = await fetch(`${API_BASE}/api/stream`, { signal: controller.signal })
```

**How the proxy works:**
The platform patches `vite.config.ts` with:
```typescript
proxy: process.env.BACKEND_PORT ? {
  "/containers/{id}/preview/api": {
    target: `http://localhost:${process.env.BACKEND_PORT}`,
    rewrite: (p) => p.replace(/^\/containers\/[^\/]+\/preview/, ""),
  }
} : undefined
```

---

## TanStack Query Setup

The project has `QueryClientProvider` in `src/providers/`. If your component needs TanStack Query, wrap App.tsx or use the existing provider:

```tsx
// src/main.tsx (if not already set up)
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
const queryClient = new QueryClient()

root.render(
  <QueryClientProvider client={queryClient}>
    <App />
  </QueryClientProvider>
)
```

---

## Common Patterns

### Loading state
```tsx
const { data, isLoading, error } = useQuery({ queryKey: ['items'], queryFn: fetchItems })
if (isLoading) return <div className="flex justify-center p-8"><Loader2 className="animate-spin h-6 w-6" /></div>
if (error) return <p className="text-destructive">Error: {error.message}</p>
```

### Optimistic updates
```tsx
const queryClient = useQueryClient()
const mutation = useMutation({
  mutationFn: deleteItem,
  onSuccess: () => queryClient.invalidateQueries({ queryKey: ['items'] })
})
```

### useEffect cleanup
```tsx
useEffect(() => {
  const controller = new AbortController()
  api.get('/api/data', { signal: controller.signal }).then(...)
  return () => controller.abort()
}, [])
```
