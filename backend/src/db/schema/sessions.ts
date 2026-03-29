import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { projects } from "./projects";

export const chatSessions = pgTable("chat_sessions", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  title: text("title").default("New Chat"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("idx_chat_sessions_project_id").on(table.projectId),
]);
