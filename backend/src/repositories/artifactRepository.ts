import { eq, desc } from "drizzle-orm";
import { db } from "../db";
import { artifacts } from "../db/schema";

export type ArtifactRow = typeof artifacts.$inferSelect;

export interface CreateArtifactInput {
  projectId: string;
  chatSessionId?: string;
  messageId?: string;
  type: "export" | "generated_file" | "template";
  name: string;
  filePath?: string;
  metadata?: Record<string, unknown>;
  sizeBytes?: number;
}

export async function create(
  input: CreateArtifactInput
): Promise<ArtifactRow> {
  const [artifact] = await db
    .insert(artifacts)
    .values({
      projectId: input.projectId,
      chatSessionId: input.chatSessionId,
      messageId: input.messageId,
      type: input.type,
      name: input.name,
      filePath: input.filePath,
      metadata: input.metadata ?? {},
      sizeBytes: input.sizeBytes,
    })
    .returning();

  if (!artifact) {
    throw new Error("Failed to create artifact");
  }

  return artifact;
}

export async function findByProjectId(
  projectId: string
): Promise<ArtifactRow[]> {
  return db
    .select()
    .from(artifacts)
    .where(eq(artifacts.projectId, projectId))
    .orderBy(desc(artifacts.createdAt));
}

export async function findByChatSessionId(
  chatSessionId: string
): Promise<ArtifactRow[]> {
  return db
    .select()
    .from(artifacts)
    .where(eq(artifacts.chatSessionId, chatSessionId))
    .orderBy(desc(artifacts.createdAt));
}

export async function findById(
  id: string
): Promise<ArtifactRow | undefined> {
  const [artifact] = await db
    .select()
    .from(artifacts)
    .where(eq(artifacts.id, id))
    .limit(1);

  return artifact;
}
