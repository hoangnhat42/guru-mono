# Project File Structure

```
{project}/
├── src/                        ← React Vite FRONTEND
│   ├── App.tsx                 ← Primary UI entry
│   ├── main.tsx                ← ReactDOM.createRoot
│   ├── router.tsx              ← Route definitions (createBrowserRouter)
│   ├── components/ui/          ← shadcn/ui (READ-ONLY)
│   ├── components/             ← Reusable components
│   │   └── layout/             ← Layout, Sidebar, Header
│   ├── pages/                  ← Route page components (export default function)
│   ├── hooks/                  ← Custom hooks
│   ├── lib/                    ← Utilities (api.ts, utils.ts)
│   ├── types/                  ← TypeScript interfaces
│   └── styles/                 ← Extra CSS
├── index.html                  ← READ-ONLY
├── vite.config.ts              ← READ-ONLY
├── package.json                ← READ-ONLY
│
└── backend/                    ← Go (Gin) BACKEND
    ├── main.go                 ← Entry point (router, DB, handlers)
    ├── db/
    │   ├── db.go               ← Connection pool, migration runner
    │   └── migrations/         ← SQL migration files (001_create_*.sql)
    ├── models/                 ← Go structs per entity
    │   └── {entity}.go
    ├── handlers/               ← HTTP handlers per entity
    │   └── {entity}_handler.go
    ├── go.mod                  ← READ-ONLY
    ├── go.sum                  ← Auto-generated
    ├── .air.toml               ← READ-ONLY
    └── .env                    ← Auto-generated (PORT, DATABASE_URL, DATABASE_SCHEMA)
```

## Path Rules
| What | Prefix | Example |
|------|--------|---------|
| React component | src/components/ | src/components/UserCard.tsx |
| React page | src/pages/ | src/pages/Dashboard.tsx |
| Custom hook | src/hooks/ | src/hooks/useItems.ts |
| Utility | src/lib/ | src/lib/utils.ts |
| Types | src/types/ | src/types/item.ts |
| App entry | src/ | src/App.tsx |
| Router | src/ | src/router.tsx |
| Go entry | backend/ | backend/main.go |
| Go model | backend/models/ | backend/models/task.go |
| Go handler | backend/handlers/ | backend/handlers/task_handler.go |
| Go DB | backend/db/ | backend/db/db.go |
| SQL migration | backend/db/migrations/ | backend/db/migrations/001_create_tasks.sql |

## READ-ONLY (never modify)
- src/components/ui/ — shadcn managed
- vite.config.ts, index.html, package.json, tsconfig*.json, components.json
- backend/.env, backend/go.mod, backend/go.sum, backend/.air.toml

## NEVER create (Next.js paths)
- src/app/, src/app/page.tsx, src/pages/_app.tsx, src/api/
