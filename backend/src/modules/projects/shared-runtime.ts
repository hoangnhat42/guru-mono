import { Hono } from "hono";
import { readFile, stat } from "fs/promises";
import { join } from "path";
import { exec } from "child_process";
import { promisify } from "util";
import { getProjectDir } from "../files/disk-files.service";
import { logger } from "../../lib/logger";

const execAsync = promisify(exec);
const projectApps = new Map<string, { app: Hono; loadedAt: number }>();
const CACHE_TTL = 30_000;

export const sharedRuntime = new Hono();

// Route all requests by projectId
sharedRuntime.all("/:projectId/api/*", async (c) => {
  const projectId = c.req.param("projectId");
  const subPath = c.req.path.replace(`/${projectId}/api`, "") || "/";

  try {
    const projectApp = await getOrLoadProject(projectId);

    const url = new URL(c.req.url);
    url.pathname = subPath || "/";

    const newRequest = new Request(url.toString(), {
      method: c.req.method,
      headers: c.req.raw.headers,
      body: c.req.method !== "GET" && c.req.method !== "HEAD"
        ? c.req.raw.body
        : undefined,
    });

    return await projectApp.fetch(newRequest);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    logger.error({ err, projectId, subPath }, "Shared runtime error");
    return c.json({ error: "Backend not available", details: msg }, 503);
  }
});

async function getOrLoadProject(projectId: string): Promise<Hono> {
  const cached = projectApps.get(projectId);
  const now = Date.now();

  if (cached && now - cached.loadedAt < CACHE_TTL) {
    return cached.app;
  }

  const app = await loadProjectApp(projectId);
  projectApps.set(projectId, { app, loadedAt: now });
  return app;
}

async function loadProjectApp(projectId: string): Promise<Hono> {
  const projectDir = getProjectDir(projectId);
  const backendDir = join(projectDir, "backend");
  const entryPath = join(backendDir, "src", "index.ts");

  // Check if backend code exists
  try {
    await stat(entryPath);
  } catch {
    throw new Error(`No backend found for project ${projectId}`);
  }

  // Ensure package.json exists with required deps
  await ensureBackendPackageJson(backendDir);

  // Install dependencies
  try {
    logger.info({ projectId }, "Installing backend dependencies...");
    await execAsync("bun install", { cwd: backendDir, timeout: 60_000 });
  } catch (err) {
    logger.error({ err, projectId }, "Failed to install backend deps");
    throw new Error(`Backend dependency install failed: ${err instanceof Error ? err.message : "unknown"}`);
  }

  // Auto-create database tables using drizzle-kit push
  try {
    logger.info({ projectId }, "Pushing database schema...");
    await execAsync("bunx drizzle-kit push --dialect postgresql --schema ./src/db/schema.ts --url postgresql://postgres:postgres@localhost:5432/december", {
      cwd: backendDir,
      timeout: 30_000,
    });
    logger.info({ projectId }, "Database schema pushed");
  } catch (err) {
    logger.warn({ err, projectId }, "Schema push failed (tables may already exist)");
  }

  // Dynamic import
  try {
    const module = await import(`${entryPath}?t=${Date.now()}`);
    const app = module.default as Hono;

    if (!app || typeof app.fetch !== "function") {
      throw new Error("Backend does not export a valid Hono app");
    }

    logger.info({ projectId }, "Loaded project backend");
    return app;
  } catch (err) {
    logger.error({ err, projectId, entryPath }, "Failed to load project backend");
    throw err;
  }
}

async function ensureBackendPackageJson(backendDir: string): Promise<void> {
  const pkgPath = join(backendDir, "package.json");
  try {
    await stat(pkgPath);
  } catch {
    // Create default package.json with required deps
    const pkg = {
      name: "guru-project-backend",
      version: "0.1.0",
      private: true,
      dependencies: {
        hono: "^4.7.0",
        "drizzle-orm": "^0.36.0",
        "drizzle-kit": "^0.28.0",
        postgres: "^3.4.0",
        zod: "^3.24.0",
      },
    };
    const { writeFile } = await import("fs/promises");
    await writeFile(pkgPath, JSON.stringify(pkg, null, 2));
    logger.info("Created backend package.json with default deps");
  }
}

export function invalidateProjectCache(projectId: string): void {
  projectApps.delete(projectId);
  logger.info({ projectId }, "Invalidated project backend cache");
}

export function getLoadedProjects(): string[] {
  return Array.from(projectApps.keys());
}
