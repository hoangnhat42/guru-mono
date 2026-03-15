# Database Examples (Drizzle ORM + PostgreSQL)

## Critical Rules
1. `DATABASE_URL` is **auto-injected** by the platform — never hardcode it
2. `backend/drizzle.config.ts` is READ-ONLY — never modify it
3. After writing `backend/src/db/schema.ts`, the platform auto-runs `drizzle-kit push` — tables are created immediately
4. Use `import 'dotenv/config'` at top of `backend/src/db/index.ts`
5. Every table must have an `id` (uuid, primary key) and timestamps

---

## Example 1: Schema + DB Client Setup

**User:** "Set up a database for the app"

```
I'll create the Drizzle schema and database client. The platform will auto-push the schema to Postgres.

<guru-code>
<guru-write file_path="backend/src/db/schema.ts">
import {
  pgTable, uuid, varchar, text, integer, boolean,
  timestamp, decimal, pgEnum
} from 'drizzle-orm/pg-core'
import { relations } from 'drizzle-orm'

// Enums
export const statusEnum = pgEnum('status', ['active', 'inactive', 'archived'])

// Users table
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }).notNull(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// Items table
export const items = pgTable('items', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 255 }).notNull(),
  description: text('description'),
  price: decimal('price', { precision: 10, scale: 2 }),
  quantity: integer('quantity').notNull().default(0),
  status: statusEnum('status').notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// Relations (for joins)
export const usersRelations = relations(users, ({ many }) => ({
  items: many(items),
}))

export const itemsRelations = relations(items, ({ one }) => ({
  user: one(users, { fields: [items.userId], references: [users.id] }),
}))

// TypeScript types
export type User = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert
export type Item = typeof items.$inferSelect
export type NewItem = typeof items.$inferInsert
</guru-write>
<guru-write file_path="backend/src/db/index.ts">
import 'dotenv/config'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

const sql = postgres(process.env.DATABASE_URL!, {
  max: 5,
  idle_timeout: 30,
  connect_timeout: 10,
})

export const db = drizzle(sql, { schema })
</guru-write>
</guru-code>
```

---

## Example 2: Service with CRUD Operations

**User:** "Create a service to manage items in the database"

```
<guru-code>
<guru-write file_path="backend/src/services/itemService.ts">
import { db } from '../db'
import { items, type NewItem, type Item } from '../db/schema'
import { eq, desc, like, and } from 'drizzle-orm'

export async function listItems(userId?: string): Promise<Item[]> {
  const conditions = userId ? [eq(items.userId, userId)] : []
  return db
    .select()
    .from(items)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(items.createdAt))
}

export async function getItem(id: string): Promise<Item | null> {
  const [item] = await db.select().from(items).where(eq(items.id, id))
  return item ?? null
}

export async function createItem(data: NewItem): Promise<Item> {
  const [item] = await db.insert(items).values(data).returning()
  return item!
}

export async function updateItem(
  id: string,
  data: Partial<Pick<Item, 'name' | 'description' | 'price' | 'quantity' | 'status'>>
): Promise<Item | null> {
  const [item] = await db
    .update(items)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(items.id, id))
    .returning()
  return item ?? null
}

export async function deleteItem(id: string): Promise<boolean> {
  const [deleted] = await db.delete(items).where(eq(items.id, id)).returning({ id: items.id })
  return !!deleted
}
</guru-write>
</guru-code>
```

---

## Example 3: Many-to-Many Relationship

**User:** "Add tags to items (many-to-many)"

```
<guru-code>
<guru-write file_path="backend/src/db/schema.ts">
import { pgTable, uuid, varchar, text, timestamp, primaryKey } from 'drizzle-orm/pg-core'
import { relations } from 'drizzle-orm'

export const items = pgTable('items', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const tags = pgTable('tags', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 100 }).notNull().unique(),
})

// Junction table for many-to-many
export const itemTags = pgTable('item_tags', {
  itemId: uuid('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  tagId: uuid('tag_id').notNull().references(() => tags.id, { onDelete: 'cascade' }),
}, table => [primaryKey({ columns: [table.itemId, table.tagId] })])

export const itemsRelations = relations(items, ({ many }) => ({
  itemTags: many(itemTags),
}))

export const tagsRelations = relations(tags, ({ many }) => ({
  itemTags: many(itemTags),
}))

export const itemTagsRelations = relations(itemTags, ({ one }) => ({
  item: one(items, { fields: [itemTags.itemId], references: [items.id] }),
  tag: one(tags, { fields: [itemTags.tagId], references: [tags.id] }),
}))

export type Item = typeof items.$inferSelect
export type Tag = typeof tags.$inferSelect
</guru-write>
<guru-db-push />
</guru-code>
```

---

## Example 4: Querying with Relations (joins)

```typescript
// backend/src/services/itemService.ts
import { db } from '../db'
import { items, tags, itemTags } from '../db/schema'
import { eq } from 'drizzle-orm'

// Get item with all its tags
export async function getItemWithTags(id: string) {
  return db.query.items.findFirst({
    where: eq(items.id, id),
    with: {
      itemTags: {
        with: { tag: true }
      }
    }
  })
}

// Get all items with tag count
export async function listItemsWithTags() {
  return db.query.items.findMany({
    with: {
      itemTags: {
        with: { tag: true }
      }
    },
    orderBy: (items, { desc }) => [desc(items.createdAt)]
  })
}
```

---

## Drizzle Column Types Reference

```typescript
import {
  pgTable,
  uuid,           // uuid('col').primaryKey().defaultRandom()
  varchar,        // varchar('col', { length: 255 })
  text,           // text('col')
  integer,        // integer('col').default(0)
  bigint,         // bigint('col', { mode: 'number' })
  decimal,        // decimal('col', { precision: 10, scale: 2 })
  boolean,        // boolean('col').default(false)
  timestamp,      // timestamp('col', { withTimezone: true }).defaultNow()
  jsonb,          // jsonb('col').default({})
  pgEnum,         // pgEnum('type', ['a', 'b', 'c'])
} from 'drizzle-orm/pg-core'
```

## Common Drizzle Query Operators

```typescript
import { eq, ne, gt, gte, lt, lte, like, ilike, and, or, not, isNull, isNotNull, inArray, desc, asc, count, sum, avg } from 'drizzle-orm'

// Examples
.where(eq(table.field, value))
.where(and(eq(table.a, 1), gt(table.b, 0)))
.where(or(eq(table.a, 1), eq(table.a, 2)))
.where(ilike(table.name, `%${search}%`))  // case-insensitive search
.orderBy(desc(table.createdAt))
.limit(20).offset(page * 20)
```
