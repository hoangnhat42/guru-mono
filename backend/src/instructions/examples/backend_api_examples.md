# Backend API Examples (Express + Bun)

## Critical Rules
1. ALL backend files go in `backend/src/` — NEVER in `src/`
2. `process.env.PORT` is injected by platform — never hardcode port
3. `process.env.DATABASE_URL` is injected by platform — never hardcode
4. Always `import 'dotenv/config'` at the top of `backend/src/index.ts`
5. Response format: `{ success: true, data: T }` or `{ success: false, error: string }`
6. All routes prefixed with `/api/v1/`

---

## Example 1: Full CRUD REST API

**User:** "Create a backend API for managing items"

```
I'll create a full Express backend with CRUD endpoints for items.

<guru-code>
<guru-write file_path="backend/src/index.ts">
import 'dotenv/config'
import { createApp } from './app'

const app = createApp()
const port = parseInt(process.env.PORT ?? '3001')

app.listen(port, () => {
  console.log(`🚀 Server running at http://localhost:${port}/api/v1`)
})
</guru-write>
<guru-write file_path="backend/src/app.ts">
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import { itemsRouter } from './routes/items'

export function createApp() {
  const app = express()

  app.use(helmet())
  app.use(cors({ origin: true, credentials: true }))
  app.use(morgan('dev'))
  app.use(express.json())

  // Routes
  app.use('/api/v1/items', itemsRouter)

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ success: true, status: 'ok' })
  })

  return app
}
</guru-write>
<guru-write file_path="backend/src/routes/items.ts">
import { Router } from 'express'
import { z } from 'zod'
import * as itemService from '../services/itemService'

export const itemsRouter = Router()

const createSchema = z.object({
  name: z.string().min(1, 'Name is required').max(255),
  description: z.string().optional(),
})

const updateSchema = createSchema.partial()

// GET /api/v1/items
itemsRouter.get('/', async (_req, res) => {
  try {
    const items = await itemService.listItems()
    res.json({ success: true, data: items })
  } catch (error) {
    console.error(error)
    res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// GET /api/v1/items/:id
itemsRouter.get('/:id', async (req, res) => {
  try {
    const item = await itemService.getItem(req.params.id!)
    if (!item) return res.status(404).json({ success: false, error: 'Item not found' })
    res.json({ success: true, data: item })
  } catch (error) {
    console.error(error)
    res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// POST /api/v1/items
itemsRouter.post('/', async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: parsed.error.errors[0]?.message })
  }
  try {
    const item = await itemService.createItem(parsed.data)
    res.status(201).json({ success: true, data: item })
  } catch (error) {
    console.error(error)
    res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// PATCH /api/v1/items/:id
itemsRouter.patch('/:id', async (req, res) => {
  const parsed = updateSchema.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: parsed.error.errors[0]?.message })
  }
  try {
    const item = await itemService.updateItem(req.params.id!, parsed.data)
    if (!item) return res.status(404).json({ success: false, error: 'Item not found' })
    res.json({ success: true, data: item })
  } catch (error) {
    console.error(error)
    res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// DELETE /api/v1/items/:id
itemsRouter.delete('/:id', async (req, res) => {
  try {
    const deleted = await itemService.deleteItem(req.params.id!)
    if (!deleted) return res.status(404).json({ success: false, error: 'Item not found' })
    res.json({ success: true, message: 'Item deleted' })
  } catch (error) {
    console.error(error)
    res.status(500).json({ success: false, error: 'Internal server error' })
  }
})
</guru-write>
<guru-write file_path="backend/src/services/itemService.ts">
import { db } from '../db'
import { items } from '../db/schema'
import { eq, desc } from 'drizzle-orm'

export async function listItems() {
  return db.select().from(items).orderBy(desc(items.createdAt))
}

export async function getItem(id: string) {
  const [item] = await db.select().from(items).where(eq(items.id, id))
  return item ?? null
}

export async function createItem(data: { name: string; description?: string }) {
  const [item] = await db.insert(items).values(data).returning()
  return item!
}

export async function updateItem(id: string, data: Partial<{ name: string; description: string }>) {
  const [item] = await db
    .update(items)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(items.id, id))
    .returning()
  return item ?? null
}

export async function deleteItem(id: string) {
  const [item] = await db.delete(items).where(eq(items.id, id)).returning()
  return item ?? null
}
</guru-write>
</guru-code>
```

---

## Example 2: Request Validation Middleware

**User:** "Add input validation to the API"

```
I'll add a reusable Zod validation middleware.

<guru-code>
<guru-write file_path="backend/src/middleware/validate.ts">
import type { Request, Response, NextFunction } from 'express'
import { type ZodSchema } from 'zod'

export function validate(schema: ZodSchema) {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: parsed.error.errors.map(e => ({ path: e.path.join('.'), message: e.message })),
      })
    }
    req.body = parsed.data
    next()
  }
}
</guru-write>
</guru-code>
```

Usage in routes:
```typescript
import { validate } from '../middleware/validate'
router.post('/', validate(createSchema), async (req, res) => { ... })
```

---

## Example 3: Error Handler Middleware

**User:** "Add global error handling"

```
<guru-code>
<guru-write file_path="backend/src/middleware/errorHandler.ts">
import type { Request, Response, NextFunction } from 'express'

export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction) {
  console.error('[error]', err.message, err.stack)
  res.status(500).json({
    success: false,
    error: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message,
  })
}
</guru-write>
</guru-code>
```

Add to `app.ts` AFTER all routes: `app.use(errorHandler)`

---

## Backend File Path Reference

```
backend/src/
├── index.ts           ← server entry: import 'dotenv/config', createApp().listen(PORT)
├── app.ts             ← Express factory: middleware + route mounting
├── routes/
│   └── {resource}.ts  ← Router.get/post/patch/delete handlers
├── services/
│   └── {resource}Service.ts ← DB queries via Drizzle
├── middleware/
│   ├── validate.ts    ← Zod validation middleware
│   └── errorHandler.ts ← global error handler
└── db/
    ├── index.ts       ← drizzle() client
    └── schema.ts      ← pgTable definitions
```
