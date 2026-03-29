import { boolean, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { projects } from "./projects";
import { messages } from "./messages";

export const errorLogs = pgTable("error_logs", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  message: text("message").notNull(),
  stackTrace: text("stack_trace"),
  filePath: text("file_path"),
  resolved: boolean("resolved").default(false),
  resolvedByMessageId: text("resolved_by_message_id").references(
    () => messages.id
  ),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("idx_error_logs_project_id").on(table.projectId),
  index("idx_error_logs_resolved").on(table.resolved),
]);
