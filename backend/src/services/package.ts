import { exec } from "child_process";
import { promisify } from "util";
import path from "path";
import fs from "fs/promises";
import * as processService from "./process";
import { pgClient } from "../db";
import { toSchemaName, provisionProjectSchema } from "../db/projectDb";

const execAsync = promisify(exec);

function getCwd(id: string, scope: "frontend" | "backend" = "frontend"): string {
  const cwd = processService.getProjectPath(id);
  if (!cwd) throw new Error("Project not found");
  return scope === "backend" ? path.join(cwd, "backend") : cwd;
}

export async function addDependency(
  id: string,
  packageName: string,
  isDev: boolean = false,
  scope: "frontend" | "backend" = "frontend"
): Promise<string> {
  const cwd = getCwd(id, scope);
  const devFlag = isDev ? "--dev" : "";
  const cmd = `bun add ${packageName} ${devFlag}`.trim();
  const { stdout, stderr } = await execAsync(cmd, { cwd, timeout: 60_000 });
  return stdout || stderr;
}

// Mutex to prevent concurrent db:push from conflicting
let dbPushLock: Promise<void> = Promise.resolve();

export async function runDbPush(id: string): Promise<string> {
  // Serialize db:push calls to avoid concurrent schema conflicts
  const previousLock = dbPushLock;
  let releaseLock: () => void;
  dbPushLock = new Promise<void>((resolve) => { releaseLock = resolve; });

  await previousLock;

  const cwd = getCwd(id, "backend");
  const schemaName = toSchemaName(id);

  try {
    // Ensure the project schema exists in PostgreSQL
    await provisionProjectSchema(id);

    // Step 1: Clear drizzle output dir for a fresh generate
    const drizzleDir = path.join(cwd, "drizzle");
    await fs.rm(drizzleDir, { recursive: true, force: true }).catch(() => {});

    // Step 2: Generate migration SQL from schema code (no DB connection needed)
    const { stdout: genOut, stderr: genErr } = await execAsync(
      "bunx drizzle-kit generate",
      { cwd, timeout: 30_000 }
    );
    console.log(`[package] drizzle-kit generate:`, genOut || genErr);

    // Step 3: Find generated SQL files
    const entries = await fs.readdir(drizzleDir).catch(() => [] as string[]);
    const sqlFiles = entries.filter(f => f.endsWith(".sql")).sort();

    if (sqlFiles.length === 0) {
      console.log(`[package] No migration SQL generated — schema may be up to date`);
      return "No migration SQL generated";
    }

    // Step 4: Read all SQL files and concatenate
    let allSql = "";
    for (const file of sqlFiles) {
      const content = await fs.readFile(path.join(drizzleDir, file), "utf-8");
      allSql += content + "\n";
    }
    console.log(`[package] Generated SQL (${allSql.length} chars) from ${sqlFiles.length} file(s)`);

    // Step 5: Execute SQL in a transaction with search_path set to the project schema.
    // SET LOCAL is scoped to the current transaction, so it doesn't affect other connections.
    await pgClient.begin(async (tx) => {
      await tx.unsafe(`SET LOCAL search_path TO "${schemaName}", public`);
      await tx.unsafe(allSql);
    });

    console.log(`[package] Migration applied to schema "${schemaName}"`);
    return `Migration applied: ${sqlFiles.join(", ")}`;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // If tables already exist, that's OK — schema is already up to date
    if (msg.includes("already exists")) {
      console.log(`[package] Tables already exist in "${schemaName}" — skipping`);
      return "Tables already exist";
    }
    throw err;
  } finally {
    releaseLock!();
  }
}

export async function buildProject(id: string): Promise<string> {
  const cwd = getCwd(id, "frontend");
  const { stdout, stderr } = await execAsync("bun run build", { cwd });
  return stdout || stderr;
}
