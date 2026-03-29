import { eq } from "drizzle-orm";
import { db } from "../../db";
import { projects } from "../../db/schema";
import { AppError } from "../../lib/errors";

export async function createProject(input: {
  id: string;
  name: string;
  containerId?: string;
  containerPort?: number;
  containerStatus?: string;
}) {
  const [project] = await db
    .insert(projects)
    .values({
      id: input.id,
      name: input.name,
      containerId: input.containerId,
      containerPort: input.containerPort,
      containerStatus: input.containerStatus ?? "stopped",
    })
    .returning();
  return project;
}

export async function getProject(id: string) {
  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, id));
  if (!project) throw AppError.notFound("Project", id);
  return project;
}

export async function listProjects() {
  return db.select().from(projects);
}

export async function deleteProject(id: string) {
  const [deleted] = await db
    .delete(projects)
    .where(eq(projects.id, id))
    .returning();
  if (!deleted) throw AppError.notFound("Project", id);
  return deleted;
}

export async function updateProject(
  id: string,
  data: Partial<{
    name: string;
    containerId: string;
    containerPort: number;
    containerStatus: string;
  }>
) {
  const [updated] = await db
    .update(projects)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(projects.id, id))
    .returning();
  if (!updated) throw AppError.notFound("Project", id);
  return updated;
}
