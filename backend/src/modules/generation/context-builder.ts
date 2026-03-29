import { eq, desc } from "drizzle-orm";
import { db } from "../../db";
import { fileOperations } from "../../db/schema";
import * as diskFiles from "../files/disk-files.service";
import { logger } from "../../lib/logger";

interface ContextOptions {
  containerId: string;
  activeFiles?: string[];   // Files user is viewing in editor
}

export async function buildContext(options: ContextOptions): Promise<string> {
  const { containerId, activeFiles = [] } = options;

  // 1. File tree (paths only) — always included, lightweight
  const fileTree = await diskFiles.getFileTree(containerId);
  const treePaths = flattenTree(fileTree);

  // 2. Active files — content of files user is viewing
  const activeContents: { path: string; content: string }[] = [];
  for (const filePath of activeFiles) {
    try {
      const content = await diskFiles.readProjectFile(containerId, filePath);
      activeContents.push({ path: filePath, content });
    } catch {
      // File may not exist
    }
  }

  // 3. Recently changed files — from file_operations table
  const recentOps = await db
    .select({
      filePath: fileOperations.filePath,
      type: fileOperations.type,
    })
    .from(fileOperations)
    .where(eq(fileOperations.projectId, containerId))
    .orderBy(desc(fileOperations.createdAt))
    .limit(20);

  const recentlyChanged = [...new Set(recentOps.map((op) => op.filePath))];

  // 4. Read recently changed files that aren't already in active files
  const changedContents: { path: string; content: string }[] = [];
  const activeSet = new Set(activeFiles);
  for (const filePath of recentlyChanged.slice(0, 5)) {
    if (activeSet.has(filePath)) continue;
    try {
      const content = await diskFiles.readProjectFile(containerId, filePath);
      changedContents.push({ path: filePath, content });
    } catch {
      // File may have been deleted
    }
  }

  // Build context string
  let context = `## Project File Structure\n\`\`\`\n${treePaths.join("\n")}\n\`\`\`\n\n`;

  if (activeContents.length > 0) {
    context += `## Active Files (user is viewing)\n\n`;
    for (const { path, content } of activeContents) {
      context += `### ${path}\n\`\`\`\n${content}\n\`\`\`\n\n`;
    }
  }

  if (changedContents.length > 0) {
    context += `## Recently Modified Files\n\n`;
    for (const { path, content } of changedContents) {
      context += `### ${path}\n\`\`\`\n${content}\n\`\`\`\n\n`;
    }
  }

  context += `## Reading Other Files\nIf you need to read a file not shown above, use <dec-read path="file/path" /> and I will provide its content.\n`;

  return context;
}

function flattenTree(
  items: diskFiles.FileItem[],
  prefix = ""
): string[] {
  const paths: string[] = [];
  for (const item of items) {
    const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
    paths.push(item.type === "directory" ? `${fullPath}/` : fullPath);
    if (item.children) {
      paths.push(...flattenTree(item.children, fullPath));
    }
  }
  return paths;
}
