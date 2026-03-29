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
  // Keep /api/... prefix — backend apps define routes like app.route("/api/notes", ...)
  const apiPath = c.req.path.replace(`/${projectId}`, "") || "/";

  try {
    const projectApp = await getOrLoadProject(projectId);

    const url = new URL(c.req.url);
    url.pathname = apiPath;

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

  // Always create db/index.ts with project-specific schema search_path
  const schemaName = `p_${projectId.replace(/-/g, "_")}`;
  const dbDir = join(backendDir, "src", "db");
  const dbIndexPath = join(dbDir, "index.ts");
  try {
    const { mkdir: mkdirFs, writeFile: writeFs } = await import("fs/promises");
    await mkdirFs(dbDir, { recursive: true });
    const dbCode = `import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
const sql = postgres(process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/december", {
  connection: { search_path: "${schemaName}" },
});
export const db = drizzle(sql, { schema });
`;
    await writeFs(dbIndexPath, dbCode);
    logger.info({ projectId, schemaName }, "Configured DB with project schema");
  } catch (err) {
    logger.warn({ err, projectId }, "Failed to create db/index.ts");
  }

  // Install dependencies
  try {
    logger.info({ projectId }, "Installing backend dependencies...");
    await execAsync("bun install", { cwd: backendDir, timeout: 60_000 });
  } catch (err) {
    logger.error({ err, projectId }, "Failed to install backend deps");
    throw new Error(`Backend dependency install failed: ${err instanceof Error ? err.message : "unknown"}`);
  }

  // Auto-create database tables in project-specific PostgreSQL schema
  try {
    logger.info({ projectId, schemaName }, "Setting up project database schema...");
    const schemaPath = join(backendDir, "src", "db", "schema.ts");
    try {
      await stat(schemaPath);
      const { default: pg } = await import("postgres");
      const sql = pg("postgresql://postgres:postgres@localhost:5432/december");
      const schemaContent = await (await import("fs/promises")).readFile(schemaPath, "utf-8");

      // Create project-specific PostgreSQL schema
      await sql.unsafe(`CREATE SCHEMA IF NOT EXISTS ${schemaName}`);

      // Parse table definitions from Drizzle schema
      const tableMatches = schemaContent.matchAll(/pgTable\("(\w+)",\s*\{([^}]+)\}/g);
      for (const match of tableMatches) {
        const tableName = match[1];
        const columnsRaw = match[2];

        const columns: string[] = [];
        const colMatches = columnsRaw.matchAll(/(\w+):\s*(serial|text|boolean|integer|timestamp|varchar)\("(\w+)"(?:,\s*\{[^}]*\})?\)([^,]*)/g);
        for (const col of colMatches) {
          const colName = col[3];
          const colType = col[2];
          const rest = col[4];

          let sqlType = "TEXT";
          if (colType === "serial") sqlType = "SERIAL";
          else if (colType === "text" || colType === "varchar") sqlType = "TEXT";
          else if (colType === "boolean") sqlType = "BOOLEAN";
          else if (colType === "integer") sqlType = "INTEGER";
          else if (colType === "timestamp") sqlType = "TIMESTAMP";

          let constraints = "";
          if (rest.includes("primaryKey")) constraints += " PRIMARY KEY";
          if (rest.includes("notNull")) constraints += " NOT NULL";
          if (rest.includes("defaultNow")) constraints += " DEFAULT NOW()";
          if (rest.includes("default(false)")) constraints += " DEFAULT FALSE";
          if (rest.includes("default(true)")) constraints += " DEFAULT TRUE";

          columns.push(`${colName} ${sqlType}${constraints}`);
        }

        if (columns.length > 0) {
          // Create in project-specific schema — no conflict with other projects
          await sql.unsafe(`DROP TABLE IF EXISTS ${schemaName}.${tableName} CASCADE`);
          await sql.unsafe(`CREATE TABLE ${schemaName}.${tableName} (${columns.join(", ")})`);
          logger.info({ projectId, schemaName, tableName }, "Table created in project schema");
        }
      }

      await sql.end();
    } catch {
      // No schema file or parse error — skip
    }
  } catch (err) {
    logger.warn({ err, projectId }, "Auto table creation failed");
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
        "@hono/zod-validator": "^0.4.0",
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
