import * as projectRepo from "../repositories/projectRepository";

export interface ProjectMetadata {
  id: string;
  name: string;
  description?: string;
  category: string;
  containerId: string;
  createdAt: string;
  updatedAt: string;
}

function toProjectMetadata(row: projectRepo.ProjectRow): ProjectMetadata {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    category: row.category,
    containerId: row.containerId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function createProject(
  id: string,
  name: string,
  category: string,
  containerId: string,
  description?: string,
  diskPath?: string
): Promise<ProjectMetadata> {
  const row = await projectRepo.create({
    id,
    name,
    category,
    containerId,
    description,
    diskPath,
  });

  return toProjectMetadata(row);
}

export async function createProjectWithSession(
  id: string,
  name: string,
  category: string,
  containerId: string,
  description?: string,
  diskPath?: string
): Promise<{ project: ProjectMetadata; sessionId: string }> {
  const { project: row, sessionId } =
    await projectRepo.createWithInitialSession({
      id,
      name,
      category,
      containerId,
      description,
      diskPath,
    });

  return { project: toProjectMetadata(row), sessionId };
}

export async function getProject(
  id: string
): Promise<ProjectMetadata | null> {
  const row = await projectRepo.findByIdOrContainerId(id);
  return row ? toProjectMetadata(row) : null;
}

export async function getAllProjects(): Promise<ProjectMetadata[]> {
  const rows = await projectRepo.findAll();
  return rows.map(toProjectMetadata);
}

export async function updateProject(
  id: string,
  updates: Partial<Pick<ProjectMetadata, "name" | "description" | "category">>
): Promise<ProjectMetadata | null> {
  const row = await projectRepo.update(id, updates);
  return row ? toProjectMetadata(row) : null;
}

export async function deleteProject(id: string): Promise<boolean> {
  return projectRepo.softDelete(id);
}
