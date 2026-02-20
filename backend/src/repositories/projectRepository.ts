import { eq, and, isNull, desc, sql } from "drizzle-orm";
import { db } from "../db";
import { projects, chatSessions } from "../db/schema";

export interface CreateProjectInput {
  id: string;
  userId: string;
  name: string;
  category: string;
  containerId: string;
  description?: string;
  diskPath?: string;
}

export interface UpdateProjectInput {
  name?: string;
  description?: string;
  category?: string;
}

export type ProjectRow = typeof projects.$inferSelect;

export async function create(input: CreateProjectInput): Promise<ProjectRow> {
  const [project] = await db
    .insert(projects)
    .values({
      id: input.id,
      userId: input.userId,
      containerId: input.containerId,
      name: input.name,
      description: input.description,
      category: input.category,
      diskPath: input.diskPath,
    })
    .returning();

  if (!project) {
    throw new Error("Failed to create project");
  }

  return project;
}

export async function createWithInitialSession(
  input: CreateProjectInput
): Promise<{ project: ProjectRow; sessionId: string }> {
  return await db.transaction(async (tx) => {
    const [project] = await tx
      .insert(projects)
      .values({
        id: input.id,
        userId: input.userId,
        containerId: input.containerId,
        name: input.name,
        description: input.description,
        category: input.category,
        diskPath: input.diskPath,
      })
      .returning();

    if (!project) {
      throw new Error("Failed to create project");
    }

    const [session] = await tx
      .insert(chatSessions)
      .values({
        projectId: project.id,
        containerId: input.containerId,
      })
      .returning();

    if (!session) {
      throw new Error("Failed to create initial chat session");
    }

    return { project, sessionId: session.id };
  });
}

export async function findById(
  id: string,
  userId: string
): Promise<ProjectRow | undefined> {
  const [project] = await db
    .select()
    .from(projects)
    .where(
      and(
        eq(projects.id, id),
        eq(projects.userId, userId),
        isNull(projects.deletedAt)
      )
    )
    .limit(1);

  return project;
}

export async function findByContainerId(
  containerId: string,
  userId: string
): Promise<ProjectRow | undefined> {
  const [project] = await db
    .select()
    .from(projects)
    .where(
      and(
        eq(projects.containerId, containerId),
        eq(projects.userId, userId),
        isNull(projects.deletedAt)
      )
    )
    .limit(1);

  return project;
}

export async function findByIdOrContainerId(
  id: string,
  userId: string
): Promise<ProjectRow | undefined> {
  const byId = await findById(id, userId);
  if (byId) return byId;
  return findByContainerId(id, userId);
}

export async function findAll(userId: string): Promise<ProjectRow[]> {
  return db
    .select()
    .from(projects)
    .where(
      and(
        eq(projects.userId, userId),
        eq(projects.status, "active"),
        isNull(projects.deletedAt)
      )
    )
    .orderBy(desc(projects.updatedAt));
}

export async function update(
  id: string,
  userId: string,
  input: UpdateProjectInput
): Promise<ProjectRow | undefined> {
  const project = await findByIdOrContainerId(id, userId);
  if (!project) return undefined;

  const [updated] = await db
    .update(projects)
    .set({
      ...(input.name !== undefined && { name: input.name }),
      ...(input.description !== undefined && { description: input.description }),
      ...(input.category !== undefined && { category: input.category }),
    })
    .where(eq(projects.id, project.id))
    .returning();

  return updated;
}

export async function softDelete(
  id: string,
  userId: string
): Promise<boolean> {
  const project = await findByIdOrContainerId(id, userId);
  if (!project) return false;

  await db
    .update(projects)
    .set({
      deletedAt: new Date(),
      status: "deleted",
    })
    .where(eq(projects.id, project.id));

  return true;
}

export async function hardDelete(
  id: string,
  userId: string
): Promise<boolean> {
  const project = await findByIdOrContainerId(id, userId);
  if (!project) return false;

  await db.delete(projects).where(eq(projects.id, project.id));
  return true;
}
