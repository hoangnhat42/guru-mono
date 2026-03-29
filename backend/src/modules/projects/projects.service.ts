import { eq } from "drizzle-orm";
import { cp, mkdir, readdir, readFile, writeFile } from "fs/promises";
import { join } from "path";
import { db } from "../../db";
import { projects } from "../../db/schema";
import { AppError } from "../../lib/errors";
import { logger } from "../../lib/logger";
import * as diskFiles from "../files/disk-files.service";
import * as buildWorker from "./build-worker";
import { v4 as uuidv4 } from "uuid";

export async function createProject(input: {
  name: string;
  description?: string;
  projectType: string;
}) {
  const id = uuidv4();

  // Copy template to disk
  await diskFiles.createProjectFromTemplate(id, input.projectType, input.name);

  // Insert into DB
  const [project] = await db
    .insert(projects)
    .values({
      id,
      name: input.name,
      description: input.description,
      projectType: input.projectType,
      phase: "setup",
      buildStatus: "pending",
      previewUrl: `/preview/${id}`,
    })
    .returning();

  // Queue initial build
  await buildWorker.queueBuild(id);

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
  // Delete files from disk
  await diskFiles.deleteProject(id);

  // Delete from DB (cascades to sessions, messages, etc.)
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
    description: string;
    phase: string;
    buildStatus: string;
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

export async function touchProject(id: string) {
  await db
    .update(projects)
    .set({ lastActivityAt: new Date() })
    .where(eq(projects.id, id));
}

export async function triggerBuild(id: string) {
  const project = await getProject(id);
  await buildWorker.queueBuild(project.id);
  return { message: "Build queued", projectId: id };
}

export async function scaffoldBackend(projectId: string, projectName: string) {
  const projectDir = diskFiles.getProjectDir(projectId);
  const backendDir = join(projectDir, "backend");
  const templateDir = join(process.cwd(), "templates", "backend", "base");

  await mkdir(backendDir, { recursive: true });
  await cp(templateDir, backendDir, { recursive: true });

  // Replace placeholders
  async function replaceInDir(dir: string, search: string, replace: string) {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory() && entry.name !== "node_modules") {
        await replaceInDir(fullPath, search, replace);
      } else if (entry.name.match(/\.(ts|json|md)$/)) {
        const content = await readFile(fullPath, "utf-8");
        if (content.includes(search)) {
          await writeFile(fullPath, content.replaceAll(search, replace));
        }
      }
    }
  }

  await replaceInDir(backendDir, "{{PROJECT_NAME}}", projectName);

  logger.info({ projectId }, "Backend scaffolded from template");
}
