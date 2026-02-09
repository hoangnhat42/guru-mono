import fs from "fs/promises";
import path from "path";

export interface ProjectMetadata {
  id: string;
  name: string;
  description?: string;
  category: string;
  containerId: string;
  createdAt: string;
  updatedAt: string;
}

const PROJECTS_FILE = path.join(process.cwd(), "data", "projects.json");

async function ensureDataDir(): Promise<void> {
  const dataDir = path.dirname(PROJECTS_FILE);
  try {
    await fs.access(dataDir);
  } catch {
    await fs.mkdir(dataDir, { recursive: true });
  }
}

async function readProjects(): Promise<ProjectMetadata[]> {
  try {
    await ensureDataDir();
    const content = await fs.readFile(PROJECTS_FILE, "utf-8");
    return JSON.parse(content);
  } catch {
    return [];
  }
}

async function writeProjects(projects: ProjectMetadata[]): Promise<void> {
  await ensureDataDir();
  await fs.writeFile(PROJECTS_FILE, JSON.stringify(projects, null, 2), "utf-8");
}

export async function createProject(
  id: string,
  name: string,
  category: string,
  containerId: string,
  description?: string
): Promise<ProjectMetadata> {
  const projects = await readProjects();
  const now = new Date().toISOString();

  const project: ProjectMetadata = {
    id,
    name,
    description,
    category,
    containerId,
    createdAt: now,
    updatedAt: now,
  };

  projects.push(project);
  await writeProjects(projects);

  return project;
}

export async function getProject(id: string): Promise<ProjectMetadata | null> {
  const projects = await readProjects();
  return projects.find((p) => p.id === id || p.containerId === id) || null;
}

export async function getAllProjects(): Promise<ProjectMetadata[]> {
  return readProjects();
}

export async function updateProject(
  id: string,
  updates: Partial<Pick<ProjectMetadata, "name" | "description" | "category">>
): Promise<ProjectMetadata | null> {
  const projects = await readProjects();
  const index = projects.findIndex((p) => p.id === id || p.containerId === id);

  if (index === -1) return null;

  projects[index] = {
    ...projects[index],
    ...updates,
    id: projects[index].id,
    containerId: projects[index].containerId,
    createdAt: projects[index].createdAt,
    updatedAt: new Date().toISOString(),
  };

  await writeProjects(projects);
  return projects[index];
}

export async function deleteProject(id: string): Promise<boolean> {
  const projects = await readProjects();
  const initialLength = projects.length;
  const filtered = projects.filter((p) => p.id !== id && p.containerId !== id);

  if (filtered.length === initialLength) return false;

  await writeProjects(filtered);
  return true;
}
