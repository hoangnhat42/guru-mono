# Project Structure and File Permissions

## Current Project Structure

```
{project}/                          ← project root
│
├── ── FRONTEND (React Vite) ──────────────────────────────────────────
│   src/
│   ├── App.tsx                     ← PRIMARY COMPONENT — preview loads this
│   ├── main.tsx                    ← ReactDOM.createRoot, mounts App.tsx
│   ├── components/
│   │   ├── ui/                     ← shadcn/ui (READ-ONLY, never modify)
│   │   ├── layout/                 ← layout components (Navbar, Sidebar, etc.)
│   │   └── [feature]/              ← feature-specific components
│   ├── pages/                      ← React Router pages (if multi-page app)
│   ├── hooks/                      ← custom React hooks
│   ├── lib/
│   │   └── utils.ts                ← utility functions (cn(), formatDate(), etc.)
│   ├── types/                      ← TypeScript type definitions
│   ├── styles/                     ← additional CSS if needed
│   └── providers/                  ← React context providers
│
│   index.html                      ← Vite HTML entry (READ-ONLY)
│   vite.config.ts                  ← managed by platform (READ-ONLY)
│   tailwind.config.ts              ← Tailwind config
│   tsconfig.json                   ← TypeScript config
│   components.json                 ← shadcn/ui config (READ-ONLY)
│   package.json                    ← READ-ONLY (use <guru-add-dependency>)
│
└── ── BACKEND (Express) — optional, created on demand ────────────────
    backend/
    ├── src/
    │   ├── index.ts                ← server entry (listen on process.env.PORT)
    │   ├── app.ts                  ← createApp() with middleware + route mounting
    │   ├── routes/                 ← Express routers (one file per resource)
    │   │   └── items.ts
    │   ├── services/               ← business logic, DB queries
    │   │   └── itemService.ts
    │   ├── middleware/             ← custom Express middleware
    │   └── db/
    │       ├── index.ts            ← Drizzle client (reads DATABASE_URL from env)
    │       └── schema.ts           ← pgTable definitions (your app's tables)
    ├── package.json                ← READ-ONLY (use <guru-add-dependency scope="backend">)
    ├── drizzle.config.ts           ← READ-ONLY (managed by platform)
    ├── tsconfig.json               ← READ-ONLY
    └── .env                        ← auto-written by platform (PORT + DATABASE_URL)
```

---

## Allowed Files (You Can Write)

### Frontend
- `src/App.tsx` — primary component, always up to date
- `src/main.tsx` — only if changing providers or root config
- `src/**/*.tsx`, `src/**/*.ts` — any new or modified frontend files
- `src/styles/**/*.css` — custom styles
- `tailwind.config.ts` — only if adding custom tokens/plugins
- `README.md`

### Backend (when in full-stack mode)
- `backend/src/**/*.ts` — any new or modified backend files
- `backend/src/db/schema.ts` — table definitions (triggers auto db:push)

---

## Forbidden Files (Never Write)

| File / Directory | Reason |
|---|---|
| `src/components/ui/**` | shadcn managed, auto-generated |
| `vite.config.ts` | managed by platform for PORT + proxy |
| `index.html` | Vite HTML entry, platform managed |
| `package.json` | use `<guru-add-dependency>` |
| `backend/package.json` | use `<guru-add-dependency scope="backend">` |
| `bun.lock`, `backend/bun.lock` | auto-generated |
| `tsconfig*.json` | TypeScript config, don't touch |
| `components.json` | shadcn config |
| `backend/drizzle.config.ts` | managed by platform |
| `backend/.env` | written by platform with PORT + DATABASE_URL |

---

## File Naming Conventions

| Type | Convention | Example |
|---|---|---|
| React component | PascalCase | `UserCard.tsx`, `ItemList.tsx` |
| React page | PascalCase | `Dashboard.tsx`, `Settings.tsx` |
| Custom hook | camelCase + `use` prefix | `useItems.ts`, `useAuth.ts` |
| Utility function | camelCase | `formatDate.ts`, `utils.ts` |
| TypeScript types | camelCase | `item.ts`, `user.ts` |
| Express route | camelCase | `items.ts`, `users.ts` |
| Express service | camelCase + Service | `itemService.ts` |

---

## Import Conventions

### Frontend
```tsx
// Use @/ alias — maps to src/
import { Button } from '@/components/ui/button'
import { useItems } from '@/hooks/useItems'
import type { Item } from '@/types/item'
import { formatDate } from '@/lib/utils'

// NEVER use relative paths like:
import { Button } from '../../../components/ui/button'  // WRONG
```

### Backend
```typescript
// Use @/ alias — maps to backend/src/
import { db } from '@/db'
import { items } from '@/db/schema'
import { itemService } from '@/services/itemService'
```

---

## Recommended Directory Structure by App Type

### Simple SPA (todo, calculator, form)
```
src/
├── App.tsx          ← everything here or split into:
└── components/
    └── [ComponentName].tsx
```

### Multi-page app (dashboard, admin panel)
```
src/
├── App.tsx          ← BrowserRouter + Routes
├── pages/
│   ├── Home.tsx
│   ├── Dashboard.tsx
│   └── Settings.tsx
├── components/
│   ├── layout/
│   │   ├── Navbar.tsx
│   │   └── Sidebar.tsx
│   └── [feature]/
└── hooks/
    └── use[Feature].ts
```

### Full-stack app
```
src/                     ← frontend
backend/src/             ← backend
├── index.ts
├── app.ts
├── routes/
│   └── [resource].ts
├── services/
│   └── [resource]Service.ts
└── db/
    ├── index.ts
    └── schema.ts
```
