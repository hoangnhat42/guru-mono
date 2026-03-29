// ============================================================
// DATABASE SCHEMA — Define your tables here
// ============================================================
// Import types you need:
//   pgTable, serial, text, boolean, integer, timestamp, varchar
//   from "drizzle-orm/pg-core"
//
// Import operators in route files (NOT here):
//   eq, and, or, desc, asc from "drizzle-orm"
// ============================================================

import { pgTable, serial, text, boolean, integer, timestamp } from "drizzle-orm/pg-core";

// Example table — replace with your own:
// export const todos = pgTable("todos", {
//   id: serial("id").primaryKey(),
//   text: text("text").notNull(),
//   completed: boolean("completed").default(false),
//   createdAt: timestamp("created_at").defaultNow(),
//   updatedAt: timestamp("updated_at").defaultNow(),
// });
