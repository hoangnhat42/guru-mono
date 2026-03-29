import { index, pgTable, text, integer, timestamp } from "drizzle-orm/pg-core";

export const projects = pgTable("projects", {
  id: text("id").primaryKey(),
  name: text("name").notNull().default("Untitled"),
  description: text("description"),
  projectType: text("project_type").notNull().default("blank"),
  phase: text("phase").notNull().default("setup"),
  buildStatus: text("build_status").notNull().default("pending"),
  buildError: text("build_error"),
  previewUrl: text("preview_url"),
  // Legacy Docker fields (will be removed later)
  containerId: text("container_id"),
  containerPort: integer("container_port"),
  containerStatus: text("container_status").default("stopped"),
  templateType: text("template_type").default("nextjs"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  currentVersion: integer("current_version").default(0),
  lastActivityAt: timestamp("last_activity_at").notNull().defaultNow(),
}, (table) => [
  index("idx_projects_container_id").on(table.containerId),
  index("idx_projects_phase").on(table.phase),
  index("idx_projects_build_status").on(table.buildStatus),
]);
