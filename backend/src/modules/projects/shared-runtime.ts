import { Hono } from "hono";
import { stat } from "fs/promises";
import { join } from "path";
import { getSrcDir } from "../files/disk-files.service";
import { logger } from "../../lib/logger";

const projectApps = new Map<string, { app: Hono; loadedAt: number }>();
const CACHE_TTL = 30_000; // 30 seconds — reload if stale

export const sharedRuntime = new Hono();

// Route all requests by projectId
sharedRuntime.all("/:projectId/api/*", async (c) => {
  const projectId = c.req.param("projectId");
  const subPath = c.req.path.replace(`/${projectId}/api`, "") || "/";

  try {
    const projectApp = await getOrLoadProject(projectId);

    // Create a new request with the sub-path
    const url = new URL(c.req.url);
    url.pathname = `/api${subPath}`;

    const newRequest = new Request(url.toString(), {
      method: c.req.method,
      headers: c.req.raw.headers,
      body: c.req.method !== "GET" && c.req.method !== "HEAD"
        ? c.req.raw.body
        : undefined,
    });

    const response = await projectApp.fetch(newRequest);
    return response;
  } catch (err) {
    logger.error({ err, projectId }, "Shared runtime error");
    return c.json(
      { error: "Backend not available", details: err instanceof Error ? err.message : "Unknown" },
      503
    );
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
  const srcDir = getSrcDir(projectId);
  const backendDir = join(srcDir, "..", "backend");
  const entryPath = join(backendDir, "src", "index.ts");

  // Check if backend exists
  try {
    await stat(entryPath);
  } catch {
    throw new Error(`No backend found for project ${projectId}`);
  }

  // Dynamic import of the project's Hono app
  // Use timestamp to bust cache on reload
  try {
    const module = await import(`${entryPath}?t=${Date.now()}`);
    const app = module.default as Hono;

    if (!app || typeof app.fetch !== "function") {
      throw new Error("Project backend does not export a valid Hono app");
    }

    logger.info({ projectId }, "Loaded project backend");
    return app;
  } catch (err) {
    logger.error({ err, projectId, entryPath }, "Failed to load project backend");
    throw err;
  }
}

export function invalidateProjectCache(projectId: string): void {
  projectApps.delete(projectId);
  logger.info({ projectId }, "Invalidated project backend cache");
}

export function getLoadedProjects(): string[] {
  return Array.from(projectApps.keys());
}
