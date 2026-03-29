import { exec } from "child_process";
import { promisify } from "util";
import { cp, rm, stat } from "fs/promises";
import { join } from "path";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { projects } from "../../db/schema";
import { getSrcDir, getOutDir, getProjectDir } from "../files/disk-files.service";
import { logger } from "../../lib/logger";

const execAsync = promisify(exec);

interface BuildResult {
  success: boolean;
  error?: string;
  duration: number;
}

const buildQueue: string[] = [];
let isBuilding = false;

export async function queueBuild(projectId: string): Promise<void> {
  if (!buildQueue.includes(projectId)) {
    buildQueue.push(projectId);
    logger.info({ projectId, queueLength: buildQueue.length }, "Build queued");
  }

  // Update status
  await db
    .update(projects)
    .set({ buildStatus: "queued", updatedAt: new Date() })
    .where(eq(projects.id, projectId));

  // Process queue
  processQueue();
}

async function processQueue(): Promise<void> {
  if (isBuilding || buildQueue.length === 0) return;

  isBuilding = true;
  const projectId = buildQueue.shift()!;

  try {
    await db
      .update(projects)
      .set({ buildStatus: "building", updatedAt: new Date() })
      .where(eq(projects.id, projectId));

    const result = await buildProject(projectId);

    if (result.success) {
      await db
        .update(projects)
        .set({
          buildStatus: "ready",
          buildError: null,
          previewUrl: `/preview/${projectId}`,
          updatedAt: new Date(),
        })
        .where(eq(projects.id, projectId));
      logger.info({ projectId, duration: result.duration }, "Build succeeded");
    } else {
      await db
        .update(projects)
        .set({ buildStatus: "error", buildError: result.error || "Unknown build error", updatedAt: new Date() })
        .where(eq(projects.id, projectId));
      logger.error({ projectId, error: result.error }, "Build failed");
    }
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : "Build crashed";
    await db
      .update(projects)
      .set({ buildStatus: "error", buildError: errorMsg, updatedAt: new Date() })
      .where(eq(projects.id, projectId));
    logger.error({ err, projectId }, "Build crashed");
  } finally {
    isBuilding = false;
    // Process next in queue
    if (buildQueue.length > 0) {
      processQueue();
    }
  }
}

async function buildProject(projectId: string): Promise<BuildResult> {
  const srcDir = getSrcDir(projectId);
  const outDir = getOutDir(projectId);
  const start = Date.now();

  try {
    // Check if node_modules exists, install if not
    try {
      await stat(join(srcDir, "node_modules"));
    } catch {
      logger.info({ projectId }, "Installing dependencies...");
      await execAsync("bun install", {
        cwd: srcDir,
        timeout: 60_000, // 1 min timeout
      });
    }

    // Build (next export via output: "export" in next.config.ts)
    logger.info({ projectId }, "Building project...");
    await execAsync("bun run build", {
      cwd: srcDir,
      timeout: 120_000, // 2 min timeout
      env: { ...process.env, NODE_ENV: "production" },
    });

    // Copy out/ to project root level
    const nextOutDir = join(srcDir, "out");
    await rm(outDir, { recursive: true, force: true });
    await cp(nextOutDir, outDir, { recursive: true });

    const duration = Date.now() - start;
    return { success: true, duration };
  } catch (err) {
    const duration = Date.now() - start;
    const error = err instanceof Error ? err.message : "Unknown build error";
    return { success: false, error, duration };
  }
}

export function getBuildQueueStatus() {
  return {
    isBuilding,
    queueLength: buildQueue.length,
    queue: [...buildQueue],
  };
}
