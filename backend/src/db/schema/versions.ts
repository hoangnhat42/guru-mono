import { index, pgTable, text, integer, timestamp, jsonb } from "drizzle-orm/pg-core";
import { projects } from "./projects";

export const projectVersions = pgTable("project_versions", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  name: text("name").notNull(), // "v1", "v2", or custom name
  files: jsonb("files").notNull(), // { "app/page.tsx": "content...", ... }
  messageId: text("message_id"), // which AI message created this version
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("idx_versions_project_id").on(table.projectId),
  index("idx_versions_project_version").on(table.projectId, table.version),
]);
