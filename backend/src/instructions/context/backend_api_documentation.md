# Backend API Documentation (Express + Drizzle + Bun)

## How the Backend Works

When a user requests a backend, the platform:
1. Clones `guru-express-template` into `backend/`
2. Runs `bun install` in `backend/`
3. Writes `backend/.env` with `PORT` and `DATABASE_URL`
4. Starts `bun run dev` (which runs `bun --watch src/index.ts`)
5. Restarts the Vite frontend with `BACKEND_PORT` env so `/api` requests are proxied

Hot reload: `bun --watch` automatically restarts the Express server when any `backend/src/**/*.ts` file changes. No manual restart needed.

---

## Environment Variables (auto-injected)

```
PORT=<random_port>              ← Express listens on this
DATABASE_URL=postgresql://...   ← Points to this project's isolated Postgres schema
NODE_ENV=development
```

**Never hardcode these.** Always read from `process.env.*`.

---

## Express Template Structure

```typescript
// backend/src/index.ts — server entry
import 'dotenv/config'           // MUST be first import
import { createApp } from './app'

const app = createApp()
app.listen(parseInt(process.env.PORT ?? '3001'), () => {
  console.log(`Server on port ${process.env.PORT}`)
})
```

```typescript
// backend/src/app.ts — app factory
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'

export function createApp() {
  const app = express()
  app.use(helmet())
  app.use(cors({ origin: true, credentials: true }))  // dev: allow all origins
  app.use(morgan('dev'))
  app.use(express.json())
  // Mount routes here:
  // app.use('/api/v1/items', itemsRouter)
  return app
}
```

---

## REST API Conventions

### URL Structure
```
GET    /api/v1/items          → list all
GET    /api/v1/items/:id      → get one
POST   /api/v1/items          → create
PATCH  /api/v1/items/:id      → partial update
DELETE /api/v1/items/:id      → delete
```

### Response Format (always use this)
```typescript
// Success with data
res.json({ success: true, data: result })
res.status(201).json({ success: true, data: created })   // created

// Success no data
res.json({ success: true, message: 'Deleted successfully' })

// Client error
res.status(400).json({ success: false, error: 'Validation failed' })
res.status(404).json({ success: false, error: 'Not found' })
res.status(401).json({ success: false, error: 'Unauthorized' })

// Server error
res.status(500).json({ success: false, error: 'Internal server error' })
```

---

## Zod Validation Pattern

```typescript
import { Router } from 'express'
import { z } from 'zod'

const router = Router()

const createSchema = z.object({
  name: z.string().min(1, 'Name required').max(255),
  description: z.string().optional(),
  quantity: z.number().int().min(0).default(0),
})

router.post('/', async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: parsed.error.errors[0]?.message ?? 'Invalid input'
    })
  }
  // parsed.data is fully typed and validated
  const item = await createItem(parsed.data)
  res.status(201).json({ success: true, data: item })
})
```

---

## Adding Routes to app.ts

When creating a new resource, always:
1. Create `backend/src/routes/{resource}.ts` with the Router
2. Create `backend/src/services/{resource}Service.ts` with DB queries
3. Add `app.use('/api/v1/{resource}', {resource}Router)` to `app.ts`

```typescript
// backend/src/app.ts — always update this when adding routes
import { itemsRouter } from './routes/items'
import { usersRouter } from './routes/users'

// Inside createApp():
app.use('/api/v1/items', itemsRouter)
app.use('/api/v1/users', usersRouter)
```

---

## Database Connection

```typescript
// backend/src/db/index.ts
import 'dotenv/config'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

// DATABASE_URL is injected by platform → points to project_xxx schema in Postgres
const sql = postgres(process.env.DATABASE_URL!, { max: 5 })
export const db = drizzle(sql, { schema })
```

The `DATABASE_URL` uses `search_path=project_{containerId}`, so all tables are automatically created in the project's isolated schema. The `guru` platform schema is untouched.

---

## After Modifying schema.ts

`bun --watch` restarts the backend, but does NOT run `drizzle-kit push` automatically.
The platform detects schema.ts writes and runs db:push for you. You can also trigger it:

```xml
<guru-db-push />
```

This runs `bun run db:push` in `backend/` with the correct `DATABASE_URL`, creating/altering tables in the project schema.

---

## Import Alias in Backend

`@/` maps to `backend/src/`:
```typescript
import { db } from '@/db'
import { items } from '@/db/schema'
import { itemService } from '@/services/itemService'
```

---

## Hot Reload Behavior

`bun --watch` watches all `.ts` files under `backend/src/`. When you modify:
- `routes/items.ts` → backend restarts in ~200ms
- `db/schema.ts` → backend restarts AND platform auto-runs db:push
- `app.ts` → backend restarts, new routes are live

The frontend Vite HMR is independent — frontend changes don't restart the backend.
