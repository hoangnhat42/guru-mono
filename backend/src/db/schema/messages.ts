import { index, pgTable, text, integer, timestamp } from "drizzle-orm/pg-core";
import { chatSessions } from "./sessions";

export const messages = pgTable("messages", {
  id: text("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => chatSessions.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  content: text("content").notNull(),
  tokenCount: integer("token_count"),
  model: text("model"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("idx_messages_session_id").on(table.sessionId),
]);
