import { eq, and, desc } from "drizzle-orm";
import { db } from "../db";
import { chatSessions, projects } from "../db/schema";

export type ChatSessionRow = typeof chatSessions.$inferSelect;

export async function createSession(
  projectId: string,
  containerId: string,
  title?: string
): Promise<ChatSessionRow> {
  const [session] = await db
    .insert(chatSessions)
    .values({
      projectId,
      containerId,
      title,
    })
    .returning();

  if (!session) {
    throw new Error("Failed to create chat session");
  }

  return session;
}

export async function findById(
  id: string
): Promise<ChatSessionRow | undefined> {
  const [session] = await db
    .select()
    .from(chatSessions)
    .where(eq(chatSessions.id, id))
    .limit(1);

  return session;
}

export async function findActiveByContainerId(
  containerId: string
): Promise<ChatSessionRow | undefined> {
  const [session] = await db
    .select()
    .from(chatSessions)
    .where(
      and(
        eq(chatSessions.containerId, containerId),
        eq(chatSessions.isActive, true)
      )
    )
    .orderBy(desc(chatSessions.updatedAt))
    .limit(1);

  return session;
}

export async function findByProjectId(
  projectId: string
): Promise<ChatSessionRow[]> {
  return db
    .select()
    .from(chatSessions)
    .where(eq(chatSessions.projectId, projectId))
    .orderBy(desc(chatSessions.updatedAt));
}

export async function getOrCreateByContainerId(
  containerId: string
): Promise<ChatSessionRow> {
  const existing = await findActiveByContainerId(containerId);
  if (existing) return existing;

  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.containerId, containerId))
    .limit(1);

  if (!project) {
    throw new Error(`No project found for container ${containerId}`);
  }

  return createSession(project.id, containerId);
}

export async function updateActivity(
  sessionId: string
): Promise<void> {
  await db
    .update(chatSessions)
    .set({ updatedAt: new Date() })
    .where(eq(chatSessions.id, sessionId));
}

export async function deactivateSession(
  sessionId: string
): Promise<void> {
  await db
    .update(chatSessions)
    .set({ isActive: false })
    .where(eq(chatSessions.id, sessionId));
}

export async function updateTitle(
  sessionId: string,
  title: string
): Promise<void> {
  await db
    .update(chatSessions)
    .set({ title })
    .where(eq(chatSessions.id, sessionId));
}
