// ============================================================
// EXAMPLE CRUD ROUTE — Copy this pattern for new resources
// ============================================================
// 1. Define table in db/schema.ts
// 2. Copy this file as routes/[resource].ts
// 3. Replace "items" with your resource name
// 4. Register in index.ts: app.route("/api/items", itemsRouter)
// ============================================================

import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";       // operators from drizzle-orm
import { db } from "../db";
// import { items } from "../db/schema"; // your table
import { validate } from "../lib/validate";
import { notFound } from "../lib/errors";

const app = new Hono();

// --- Validation Schemas ---
const createSchema = z.object({
  text: z.string().min(1, "Text is required"),
});

const updateSchema = z.object({
  text: z.string().min(1).optional(),
  completed: z.boolean().optional(),
});

// --- GET / — List all ---
app.get("/", async (c) => {
  // const all = await db.query.items.findMany({
  //   orderBy: (t, { desc }) => [desc(t.createdAt)],
  // });
  // return c.json(all);
  return c.json([]);
});

// --- GET /:id — Get one ---
app.get("/:id", async (c) => {
  const id = Number(c.req.param("id"));
  // const item = await db.query.items.findFirst({ where: eq(items.id, id) });
  // if (!item) throw notFound("Item");
  // return c.json(item);
  return c.json({ id });
});

// --- POST / — Create ---
app.post("/", async (c) => {
  const body = await c.req.json();
  const v = validate(createSchema, body);
  if (!v.success) return c.json(v.error, 400);

  // const [result] = await db.insert(items).values(v.data).returning();
  // return c.json(result, 201);
  return c.json({ ...v.data, id: Date.now() }, 201);
});

// --- PUT /:id — Update ---
app.put("/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const body = await c.req.json();
  const v = validate(updateSchema, body);
  if (!v.success) return c.json(v.error, 400);

  // const [result] = await db.update(items).set({ ...v.data, updatedAt: new Date() }).where(eq(items.id, id)).returning();
  // if (!result) throw notFound("Item");
  // return c.json(result);
  return c.json({ id, ...v.data });
});

// --- DELETE /:id — Delete ---
app.delete("/:id", async (c) => {
  const id = Number(c.req.param("id"));
  // const [result] = await db.delete(items).where(eq(items.id, id)).returning();
  // if (!result) throw notFound("Item");
  return c.json({ success: true });
});

export default app;
