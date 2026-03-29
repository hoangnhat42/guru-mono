import { index, pgTable, text, integer, timestamp } from "drizzle-orm/pg-core";

export const projects = pgTable("projects", {
  id: text("id").primaryKey(),
  name: text("name").notNull().default("Untitled"),
  containerId: text("container_id"),
  containerPort: integer("container_port"),
  containerStatus: text("container_status").default("stopped"),
  templateType: text("template_type").default("nextjs"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("idx_projects_container_id").on(table.containerId),
]);
