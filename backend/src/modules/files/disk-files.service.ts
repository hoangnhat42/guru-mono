import { readdir, readFile, writeFile, mkdir, rm, rename, stat, cp } from "fs/promises";
import { join, dirname, relative, resolve } from "path";
import { logger } from "../../lib/logger";

const DATA_DIR = process.env.DATA_DIR || join(process.cwd(), "..", "data", "projects");

function validatePath(projectId: string, filePath: string): void {
  const projectDir = getProjectDir(projectId);
  // Backend files resolve against project root, frontend against src/
  const baseDir = filePath.startsWith("backend/") ? projectDir : getSrcDir(projectId);
  const resolved = resolve(baseDir, filePath);
  // Prevent directory traversal — must stay within project dir
  if (!resolved.startsWith(projectDir)) {
    throw new Error(`Path traversal detected: ${filePath}`);
  }
}
const TEMPLATES_DIR = join(process.cwd(), "templates", "frontend");

export function getProjectDir(projectId: string): string {
  return join(DATA_DIR, projectId);
}

export function getSrcDir(projectId: string): string {
  return join(DATA_DIR, projectId, "src");
}

export function getOutDir(projectId: string): string {
  return join(DATA_DIR, projectId, "out");
}

export interface FileItem {
  name: string;
  path: string;
  type: "file" | "directory";
  children?: FileItem[];
}

export interface FileContentItem extends FileItem {
  content?: string;
  children?: FileContentItem[];
}

// Copy template to create new project
export async function createProjectFromTemplate(
  projectId: string,
  projectType: string,
  projectName: string
): Promise<void> {
  const projectDir = getSrcDir(projectId);
  const baseTemplate = join(TEMPLATES_DIR, "base");
  const typeTemplate = join(TEMPLATES_DIR, projectType);

  // Create project directory
  await mkdir(projectDir, { recursive: true });

  // Copy base template
  await cp(baseTemplate, projectDir, { recursive: true });
  logger.info({ projectId, template: "base" }, "Copied base template");

  // Overlay type-specific template (if exists and not "blank" base)
  if (projectType !== "base") {
    try {
      await cp(typeTemplate, projectDir, { recursive: true, force: true });
      logger.info({ projectId, template: projectType }, "Overlaid type template");
    } catch {
      // Type template doesn't exist — use base only
      logger.info({ projectId, projectType }, "No type template found, using base");
    }
  }

  // Replace {{PROJECT_NAME}} placeholder in all files
  await replaceInFiles(projectDir, "{{PROJECT_NAME}}", projectName);

  // Write next.config.ts with basePath for preview serving
  const nextConfig = `import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  basePath: "/preview/${projectId}",
  images: { unoptimized: true },
};

export default nextConfig;
`;
  await writeFile(join(projectDir, "next.config.ts"), nextConfig, "utf-8");
  logger.info({ projectId }, "Set basePath in next.config.ts");
}

async function replaceInFiles(dir: string, search: string, replace: string): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      await replaceInFiles(fullPath, search, replace);
    } else if (entry.name.match(/\.(tsx?|jsx?|json|md|html|css)$/)) {
      const content = await readFile(fullPath, "utf-8");
      if (content.includes(search)) {
        await writeFile(fullPath, content.replaceAll(search, replace));
      }
    }
  }
}

// Get file tree (paths only, no content) — includes both src/ and backend/
export async function getFileTree(projectId: string): Promise<FileItem[]> {
  const srcDir = getSrcDir(projectId);
  const frontendTree = await buildTree(srcDir, srcDir);

  // Also include backend/ if it exists
  const backendDir = join(getProjectDir(projectId), "backend");
  try {
    await stat(backendDir);
    const backendSrcDir = join(backendDir, "src");
    const backendItems = await buildTree(backendSrcDir, backendSrcDir);
    if (backendItems.length > 0) {
      // Prefix all paths with "backend/src/" so read/write routes correctly
      const prefixPaths = (items: FileItem[], prefix: string): FileItem[] =>
        items.map((item) => ({
          ...item,
          path: `${prefix}/${item.path}`,
          children: item.children ? prefixPaths(item.children, prefix) : undefined,
        }));
      frontendTree.push({
        name: "backend",
        path: "backend",
        type: "directory",
        children: prefixPaths(backendItems, "backend/src"),
      });
    }
  } catch {
    // No backend dir
  }

  return frontendTree;
}

async function buildTree(dir: string, rootDir: string): Promise<FileItem[]> {
  const items: FileItem[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return items;
  }

  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".next" || entry.name === "out") continue;
    const fullPath = join(dir, entry.name);
    const relPath = relative(rootDir, fullPath);

    if (entry.isDirectory()) {
      const children = await buildTree(fullPath, rootDir);
      items.push({ name: entry.name, path: relPath, type: "directory", children });
    } else {
      items.push({ name: entry.name, path: relPath, type: "file" });
    }
  }

  return items.sort((a, b) => {
    if (a.type !== b.type) return a.type === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

// Get file tree with content
export async function getFileContentTree(projectId: string): Promise<FileContentItem[]> {
  const srcDir = getSrcDir(projectId);
  return buildContentTree(srcDir, srcDir);
}

async function buildContentTree(dir: string, rootDir: string): Promise<FileContentItem[]> {
  const items: FileContentItem[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return items;
  }

  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".next" || entry.name === "out") continue;
    const fullPath = join(dir, entry.name);
    const relPath = relative(rootDir, fullPath);

    if (entry.isDirectory()) {
      const children = await buildContentTree(fullPath, rootDir);
      items.push({ name: entry.name, path: relPath, type: "directory", children });
    } else {
      let content: string | undefined;
      try {
        const fileStat = await stat(fullPath);
        if (fileStat.size < 100_000) { // Skip files > 100KB
          content = await readFile(fullPath, "utf-8");
        }
      } catch {
        content = undefined;
      }
      items.push({ name: entry.name, path: relPath, type: "file", content });
    }
  }

  return items;
}

// Read single file
export async function readProjectFile(projectId: string, filePath: string): Promise<string> {
  validatePath(projectId, filePath);
  const baseDir = filePath.startsWith("backend/")
    ? getProjectDir(projectId)
    : getSrcDir(projectId);
  const fullPath = join(baseDir, filePath);
  return readFile(fullPath, "utf-8");
}

// Write single file (create dirs if needed)
export async function writeProjectFile(projectId: string, filePath: string, content: string): Promise<void> {
  validatePath(projectId, filePath);
  // Backend files go to project root, frontend files go to src/
  const baseDir = filePath.startsWith("backend/")
    ? getProjectDir(projectId)
    : getSrcDir(projectId);
  const fullPath = join(baseDir, filePath);
  await mkdir(dirname(fullPath), { recursive: true });
  await writeFile(fullPath, content, "utf-8");
  logger.debug({ projectId, filePath }, "File written");
}

// Rename file
export async function renameProjectFile(projectId: string, oldPath: string, newPath: string): Promise<void> {
  validatePath(projectId, oldPath);
  validatePath(projectId, newPath);
  const srcDir = getSrcDir(projectId);
  const oldFull = join(srcDir, oldPath);
  const newFull = join(srcDir, newPath);
  await mkdir(dirname(newFull), { recursive: true });
  await rename(oldFull, newFull);
  logger.debug({ projectId, oldPath, newPath }, "File renamed");
}

// Delete file
export async function removeProjectFile(projectId: string, filePath: string): Promise<void> {
  validatePath(projectId, filePath);
  const baseDir = filePath.startsWith("backend/")
    ? getProjectDir(projectId)
    : getSrcDir(projectId);
  const fullPath = join(baseDir, filePath);
  await rm(fullPath, { force: true });
  logger.debug({ projectId, filePath }, "File removed");
}

// List files in directory
export async function listProjectFiles(projectId: string, subPath: string = ""): Promise<string[]> {
  const dir = join(getSrcDir(projectId), subPath);
  const entries = await readdir(dir, { withFileTypes: true });
  return entries.map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
}

// Delete entire project
export async function deleteProject(projectId: string): Promise<void> {
  const projectDir = getProjectDir(projectId);
  await rm(projectDir, { recursive: true, force: true });
  logger.info({ projectId }, "Project directory deleted");
}

// Check if project out/ dir exists (build complete)
export async function hasBuiltOutput(projectId: string): Promise<boolean> {
  try {
    await stat(join(getOutDir(projectId), "index.html"));
    return true;
  } catch {
    return false;
  }
}
