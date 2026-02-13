import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  bigint,
  decimal,
  timestamp,
  jsonb,
  pgEnum,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

export const messageRoleEnum = pgEnum("message_role", [
  "user",
  "assistant",
  "system",
]);

export const projectStatusEnum = pgEnum("project_status", [
  "active",
  "archived",
  "deleted",
]);

export const attachmentTypeEnum = pgEnum("attachment_type", [
  "image",
  "document",
]);

export const artifactTypeEnum = pgEnum("artifact_type", [
  "export",
  "generated_file",
  "template",
]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: varchar("email", { length: 255 }).unique(),
  passwordHash: text("password_hash"),
  displayName: varchar("display_name", { length: 255 })
    .notNull()
    .default("Local User"),
  phoneNumber: varchar("phone_number", { length: 50 }),
  avatarUrl: text("avatar_url"),
  address: text("address"),
  status: integer("status").notNull().default(1),
  userType: integer("user_type").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    containerId: uuid("container_id").notNull().unique(),
    name: varchar("name", { length: 255 }).notNull(),
    description: text("description"),
    category: varchar("category", { length: 100 }).notNull().default("general"),
    status: projectStatusEnum("status").notNull().default("active"),
    diskPath: text("disk_path"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_projects_user_id").on(table.userId),
    index("idx_projects_updated_at").on(table.updatedAt.desc()),
    index("idx_projects_active")
      .on(table.status)
      .where(
        sql`${table.status} = 'active' AND ${table.deletedAt} IS NULL`
      ),
  ]
);

export const chatSessions = pgTable(
  "chat_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    containerId: uuid("container_id").notNull(),
    title: varchar("title", { length: 255 }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("idx_chat_sessions_project_id").on(table.projectId),
    index("idx_chat_sessions_container_id").on(table.containerId),
    index("idx_chat_sessions_updated_at").on(table.updatedAt.desc()),
    index("idx_chat_sessions_active")
      .on(table.projectId, table.isActive)
      .where(sql`${table.isActive} = true`),
  ]
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chatSessionId: uuid("chat_session_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    role: messageRoleEnum("role").notNull(),
    content: text("content").notNull(),
    tokenCount: integer("token_count"),
    modelUsed: varchar("model_used", { length: 255 }),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_messages_session_created").on(
      table.chatSessionId,
      table.createdAt
    ),
    index("idx_messages_created_at").on(table.createdAt),
  ]
);

export const messageAttachments = pgTable(
  "message_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    type: attachmentTypeEnum("type").notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    mimeType: varchar("mime_type", { length: 100 }).notNull(),
    size: integer("size").notNull().default(0),
    storagePath: text("storage_path"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_message_attachments_message_id").on(table.messageId),
  ]
);

export const modelConfigurations = pgTable(
  "model_configurations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").references(() => projects.id, {
      onDelete: "cascade",
    }),
    chatSessionId: uuid("chat_session_id").references(() => chatSessions.id, {
      onDelete: "cascade",
    }),
    provider: varchar("provider", { length: 100 })
      .notNull()
      .default("openrouter"),
    modelName: varchar("model_name", { length: 255 }).notNull(),
    baseUrl: text("base_url"),
    temperature: decimal("temperature", { precision: 3, scale: 2 }).default(
      "1.0"
    ),
    maxTokens: integer("max_tokens"),
    extraParams: jsonb("extra_params").default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("idx_model_config_project_id").on(table.projectId),
    index("idx_model_config_chat_session_id").on(table.chatSessionId),
    check(
      "model_config_scope",
      sql`${table.projectId} IS NOT NULL OR ${table.chatSessionId} IS NOT NULL`
    ),
  ]
);

export const artifacts = pgTable(
  "artifacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    chatSessionId: uuid("chat_session_id").references(() => chatSessions.id, {
      onDelete: "set null",
    }),
    messageId: uuid("message_id").references(() => messages.id, {
      onDelete: "set null",
    }),
    type: artifactTypeEnum("type").notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    filePath: text("file_path"),
    metadata: jsonb("metadata").default({}),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_artifacts_project_id").on(table.projectId),
    index("idx_artifacts_chat_session_id").on(table.chatSessionId),
  ]
);

export const usersRelations = relations(users, ({ many }) => ({
  projects: many(projects),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  user: one(users, {
    fields: [projects.userId],
    references: [users.id],
  }),
  chatSessions: many(chatSessions),
  artifacts: many(artifacts),
  modelConfigurations: many(modelConfigurations),
}));

export const chatSessionsRelations = relations(
  chatSessions,
  ({ one, many }) => ({
    project: one(projects, {
      fields: [chatSessions.projectId],
      references: [projects.id],
    }),
    messages: many(messages),
    artifacts: many(artifacts),
    modelConfigurations: many(modelConfigurations),
  })
);

export const messagesRelations = relations(messages, ({ one, many }) => ({
  chatSession: one(chatSessions, {
    fields: [messages.chatSessionId],
    references: [chatSessions.id],
  }),
  attachments: many(messageAttachments),
  artifacts: many(artifacts),
}));

export const messageAttachmentsRelations = relations(
  messageAttachments,
  ({ one }) => ({
    message: one(messages, {
      fields: [messageAttachments.messageId],
      references: [messages.id],
    }),
  })
);

export const modelConfigurationsRelations = relations(
  modelConfigurations,
  ({ one }) => ({
    project: one(projects, {
      fields: [modelConfigurations.projectId],
      references: [projects.id],
    }),
    chatSession: one(chatSessions, {
      fields: [modelConfigurations.chatSessionId],
      references: [chatSessions.id],
    }),
  })
);

export const artifactsRelations = relations(artifacts, ({ one }) => ({
  project: one(projects, {
    fields: [artifacts.projectId],
    references: [projects.id],
  }),
  chatSession: one(chatSessions, {
    fields: [artifacts.chatSessionId],
    references: [chatSessions.id],
  }),
  message: one(messages, {
    fields: [artifacts.messageId],
    references: [messages.id],
  }),
}));
