import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { projects } from "./projects";
import { messages } from "./messages";
import { fileSnapshots } from "./file-snapshots";

export const fileOperations = pgTable("file_operations", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  messageId: text("message_id").references(() => messages.id),
  snapshotId: text("snapshot_id").references(() => fileSnapshots.id),
  type: text("type").notNull(),
  filePath: text("file_path").notNull(),
  newPath: text("new_path"),
  status: text("status").notNull().default("pending"),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("idx_file_operations_project_id").on(table.projectId),
  index("idx_file_operations_message_id").on(table.messageId),
]);
