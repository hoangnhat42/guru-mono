import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { projects } from "./projects";
import { messages } from "./messages";

export const fileSnapshots = pgTable("file_snapshots", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  messageId: text("message_id").references(() => messages.id),
  filePath: text("file_path").notNull(),
  content: text("content").notNull(),
  operation: text("operation").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("idx_file_snapshots_project_id").on(table.projectId),
  index("idx_file_snapshots_message_id").on(table.messageId),
]);
