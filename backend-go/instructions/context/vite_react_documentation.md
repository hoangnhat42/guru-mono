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
// App.tsx — basic setup
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/items/:id" element={<ItemDetail />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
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

## API Calls — CRITICAL: Always Use `VITE_API_BASE`

The platform runs each project behind a proxy at `/containers/{id}/preview/`. A bare `fetch('/api/v1/...')` resolves to the **platform origin** and returns 404.

The platform injects `VITE_API_BASE=/containers/{id}/preview` into `.env.local` automatically.

**Always prefix API calls:**
```typescript
const API_BASE = import.meta.env.VITE_API_BASE ?? ''

fetch(`${API_BASE}/api/v1/items`)    // ✅ /containers/{id}/preview/api/v1/items
fetch('/api/v1/items')               // ❌ resolves to platform origin → 404
```

The full proxy chain: Browser → Next.js proxy → Platform Go Backend → Vite proxy → Go (Gin) Backend.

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
  const API_BASE = import.meta.env.VITE_API_BASE ?? ''
  const controller = new AbortController()
  fetch(`${API_BASE}/api/v1/data`, { signal: controller.signal }).then(...)
  return () => controller.abort()
}, [])
```
