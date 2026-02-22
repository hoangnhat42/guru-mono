import fs from "fs/promises";
import path from "path";
import * as processService from "./process";

const IGNORED = ["node_modules", ".next", ".git"];

export interface FileItem {
  name: string;
  path: string;
  type: "file" | "directory";
  children?: FileItem[];
  content?: string;
}

export interface FileContentItem {
  name: string;
  path: string;
  type: "file" | "directory";
  content?: string;
  children?: FileContentItem[];
}

function getBasePath(id: string): string {
  const cwd = processService.getProjectPath(id);
  if (!cwd) throw new Error("Prozess nicht gefunden");
  return cwd;
}

/**
 * Resolve a file path that may be absolute (containing basePath) or relative.
 * Prevents doubled paths like /tmp/process-apps/{id}/tmp/process-apps/{id}/...
 */
function resolveFilePath(basePath: string, filePath: string): string {
  if (path.isAbsolute(filePath) && filePath.startsWith(basePath)) {
    return filePath;
  }
  return path.join(basePath, filePath);
}

export async function listFiles(
  id: string,
  dir: string = "."
): Promise<any[]> {
  const abs = path.join(getBasePath(id), dir);
  const entries = await fs.readdir(abs, { withFileTypes: true });
  const result: any[] = [];
  for (const entry of entries) {
    if (IGNORED.includes(entry.name)) continue;
    const stat = await fs.stat(path.join(abs, entry.name));
    result.push({
      name: entry.name,
      type: entry.isDirectory() ? "directory" : "file",
      size: stat.size,
      modified: stat.mtime.toISOString(),
    });
  }
  return result;
}

async function walk(dir: string, baseDir: string): Promise<FileItem[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const items: FileItem[] = [];
  for (const entry of entries) {
    if (IGNORED.includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const relativePath = path.relative(baseDir, full);
    if (entry.isDirectory()) {
      items.push({
        name: entry.name,
        path: relativePath,
        type: "directory",
        children: await walk(full, baseDir),
      });
    } else {
      items.push({ name: entry.name, path: relativePath, type: "file" });
    }
  }
  return items;
}

export async function getFileTree(
  id: string,
  dir: string = "."
): Promise<FileItem[]> {
  const base = getBasePath(id);
  const abs = path.join(base, dir);
  return await walk(abs, base);
}

const MAX_FILE_READ_SIZE = 200 * 1024; // 200KB

async function walkWithContent(dir: string, baseDir: string): Promise<FileContentItem[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const items: FileContentItem[] = [];
  for (const entry of entries) {
    if (IGNORED.includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const relativePath = path.relative(baseDir, full);
    if (entry.isDirectory()) {
      items.push({
        name: entry.name,
        path: relativePath,
        type: "directory",
        children: await walkWithContent(full, baseDir),
      });
    } else {
      // Skip files larger than MAX_FILE_READ_SIZE to prevent memory issues
      const stat = await fs.stat(full);
      if (stat.size > MAX_FILE_READ_SIZE) {
        items.push({ name: entry.name, path: relativePath, type: "file", content: `[skipped: ${(stat.size / 1024).toFixed(0)}KB exceeds limit]` });
        continue;
      }
      const content = await fs.readFile(full, "utf8");
      items.push({ name: entry.name, path: relativePath, type: "file", content });
    }
  }
  return items;
}

export async function getFileContentTree(
  id: string,
  dir: string = "."
): Promise<FileContentItem[]> {
  console.warn('[file] ⚠️  getFileContentTree is resource-intensive. Consider using getFileTree + selective readFile instead.');
  const base = getBasePath(id);
  const abs = path.join(base, dir);
  return await walkWithContent(abs, base);
}

export async function readFile(
  id: string,
  filePath: string
): Promise<string> {
  const abs = resolveFilePath(getBasePath(id), filePath);
  const content = await fs.readFile(abs, "utf8");
  return content.replace(/^\uFEFF/, "");
}

export async function writeFile(
  id: string,
  filePath: string,
  content: string
): Promise<void> {
  const abs = resolveFilePath(getBasePath(id), filePath);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, content, "utf8");
}

export async function renameFile(
  id: string,
  oldPath: string,
  newPath: string
): Promise<void> {
  const base = getBasePath(id);
  const absOld = resolveFilePath(base, oldPath);
  const absNew = resolveFilePath(base, newPath);
  await fs.mkdir(path.dirname(absNew), { recursive: true });
  await fs.rename(absOld, absNew);
}

export async function removeFile(
  id: string,
  filePath: string
): Promise<void> {
  const abs = resolveFilePath(getBasePath(id), filePath);
  await fs.rm(abs, { recursive: true, force: true });
}
