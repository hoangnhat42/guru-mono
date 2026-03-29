import { eq, desc, and } from "drizzle-orm";
import { readdir, readFile, stat } from "fs/promises";
import { join, relative } from "path";
import { v4 as uuidv4 } from "uuid";
import { db } from "../../db";
import { projectVersions, projects } from "../../db/schema";
import { getSrcDir, getProjectDir } from "../files/disk-files.service";
import { logger } from "../../lib/logger";

// Snapshot all project source files into a version
export async function createVersion(
  projectId: string,
  name?: string,
  messageId?: string
): Promise<{ id: string; version: number; name: string }> {
  // Get next version number
  const [latest] = await db
    .select({ version: projectVersions.version })
    .from(projectVersions)
    .where(eq(projectVersions.projectId, projectId))
    .orderBy(desc(projectVersions.version))
    .limit(1);

  const nextVersion = (latest?.version ?? 0) + 1;
  const versionName = name || `v${nextVersion}`;

  // Check name uniqueness
  const [existing] = await db
    .select()
    .from(projectVersions)
    .where(
      and(
        eq(projectVersions.projectId, projectId),
        eq(projectVersions.name, versionName)
      )
    );
  if (existing) {
    throw new Error(`Version "${versionName}" already exists`);
  }

  // Snapshot all source files
  const files = await snapshotFiles(projectId);

  // Also snapshot backend files if they exist
  const backendFiles = await snapshotBackendFiles(projectId);
  const allFiles = { ...files, ...backendFiles };

  const id = uuidv4();
  await db.insert(projectVersions).values({
    id,
    projectId,
    version: nextVersion,
    name: versionName,
    files: allFiles,
    messageId,
  });

  // Update project's current version
  await db
    .update(projects)
    .set({ currentVersion: nextVersion })
    .where(eq(projects.id, projectId));

  logger.info({ projectId, version: nextVersion, name: versionName, fileCount: Object.keys(allFiles).length }, "Version created");
  return { id, version: nextVersion, name: versionName };
}

// List all versions for a project
export async function listVersions(projectId: string) {
  return db
    .select({
      id: projectVersions.id,
      version: projectVersions.version,
      name: projectVersions.name,
      createdAt: projectVersions.createdAt,
      fileCount: projectVersions.files,
    })
    .from(projectVersions)
    .where(eq(projectVersions.projectId, projectId))
    .orderBy(desc(projectVersions.version));
}

// Restore a specific version — writes files back to disk
export async function restoreVersion(projectId: string, versionId: string) {
  const [version] = await db
    .select()
    .from(projectVersions)
    .where(
      and(
        eq(projectVersions.id, versionId),
        eq(projectVersions.projectId, projectId)
      )
    );

  if (!version) throw new Error("Version not found");

  const files = version.files as Record<string, string>;
  const srcDir = getSrcDir(projectId);
  const projectDir = getProjectDir(projectId);

  const { writeFile, mkdir } = await import("fs/promises");
  const { dirname } = await import("path");

  // Write each file back to disk
  for (const [filePath, content] of Object.entries(files)) {
    const baseDir = filePath.startsWith("backend/") ? projectDir : srcDir;
    const fullPath = join(baseDir, filePath);
    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, content, "utf-8");
  }

  // Update current version
  await db
    .update(projects)
    .set({ currentVersion: version.version, updatedAt: new Date() })
    .where(eq(projects.id, projectId));

  logger.info({ projectId, version: version.version, name: version.name }, "Version restored");
  return version;
}

// Snapshot frontend source files
async function snapshotFiles(projectId: string): Promise<Record<string, string>> {
  const srcDir = getSrcDir(projectId);
  const files: Record<string, string> = {};
  await collectFiles(srcDir, srcDir, files);
  return files;
}

// Snapshot backend files
async function snapshotBackendFiles(projectId: string): Promise<Record<string, string>> {
  const backendSrc = join(getProjectDir(projectId), "backend", "src");
  const files: Record<string, string> = {};
  try {
    await stat(backendSrc);
    await collectFiles(backendSrc, join(getProjectDir(projectId), "backend"), files, "backend/");
  } catch {
    // No backend
  }
  return files;
}

async function collectFiles(
  dir: string,
  rootDir: string,
  files: Record<string, string>,
  prefix = ""
): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (["node_modules", ".next", "out", "bun.lock", "next-env.d.ts"].includes(entry.name)) continue;
    const fullPath = join(dir, entry.name);

    if (entry.isDirectory()) {
      await collectFiles(fullPath, rootDir, files, prefix);
    } else {
      try {
        const fileStat = await stat(fullPath);
        if (fileStat.size > 500_000) continue; // Skip files > 500KB
        const content = await readFile(fullPath, "utf-8");
        const relPath = prefix + relative(rootDir, fullPath);
        files[relPath] = content;
      } catch {
        // Skip unreadable files
      }
    }
  }
}
