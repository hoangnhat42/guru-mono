// EXAMPLE CRUD route file — AI should follow this pattern
// Copy this pattern when creating new routes

import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm"; // operators from drizzle-orm, NOT drizzle-orm/pg-core
import { db } from "../db";
// import { items } from "../db/schema";

const app = new Hono();

// Validation schemas
const createSchema = z.object({
  name: z.string().min(1),
});

// GET all
app.get("/", async (c) => {
  try {
    const items = await db.query.items.findMany();
    return c.json(items);
  } catch (err) {
    return c.json({ error: "Failed to fetch" }, 500);
  }
});

// POST create
app.post("/", async (c) => {
  try {
    const body = await c.req.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

    // const result = await db.insert(items).values(parsed.data).returning();
    // return c.json(result[0], 201);
    return c.json({ message: "Created" }, 201);
  } catch (err) {
    return c.json({ error: "Failed to create" }, 500);
  }
});

// PUT update
app.put("/:id", async (c) => {
  try {
    const id = Number(c.req.param("id"));
    const body = await c.req.json();

    // const result = await db.update(items).set(body).where(eq(items.id, id)).returning();
    // if (result.length === 0) return c.json({ error: "Not found" }, 404);
    // return c.json(result[0]);
    return c.json({ message: "Updated" });
  } catch (err) {
    return c.json({ error: "Failed to update" }, 500);
  }
});

// DELETE
app.delete("/:id", async (c) => {
  try {
    const id = Number(c.req.param("id"));

    // const result = await db.delete(items).where(eq(items.id, id)).returning();
    // if (result.length === 0) return c.json({ error: "Not found" }, 404);
    return c.json({ message: "Deleted" });
  } catch (err) {
    return c.json({ error: "Failed to delete" }, 500);
  }
});

export default app;
