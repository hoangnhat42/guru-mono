import fs from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import { projects, users, chatSessions } from "./schema";

const LOCAL_USER_ID = "00000000-0000-0000-0000-000000000001";
const PROJECTS_FILE = path.join(process.cwd(), "data", "projects.json");
const BASE_DIR = path.join("/tmp", "process-apps");

interface LegacyProject {
  id: string;
  name: string;
  description?: string;
  category: string;
  containerId: string;
  createdAt: string;
  updatedAt: string;
}

const connectionString =
  process.env.DATABASE_URL ??
  "postgresql://guru:guru@localhost:5433/guru_db";

const sql = postgres(connectionString, { max: 1 });
const db = drizzle(sql);

async function backfill() {
  console.log("[backfill] Starting backfill from projects.json to PostgreSQL...");

  const userExists = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, LOCAL_USER_ID))
    .limit(1);

  if (userExists.length === 0) {
    console.log("[backfill] Creating default local user...");
    await db.insert(users).values({
      id: LOCAL_USER_ID,
      email: "local@guru.dev",
      displayName: "Local User",
    });
  }

  let legacyProjects: LegacyProject[] = [];
  try {
    const content = await fs.readFile(PROJECTS_FILE, "utf-8");
    legacyProjects = JSON.parse(content);
    console.log(`[backfill] Found ${legacyProjects.length} projects in projects.json`);
  } catch {
    console.log("[backfill] No projects.json found or it is empty. Nothing to backfill.");
    await sql.end();
    return;
  }

  let imported = 0;
  let skipped = 0;

  for (const legacy of legacyProjects) {
    const existing = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.containerId, legacy.containerId))
      .limit(1);

    if (existing.length > 0) {
      console.log(`[backfill] Skipping "${legacy.name}" (container ${legacy.containerId.slice(0, 8)}) — already exists`);
      skipped++;
      continue;
    }

    const diskPath = path.join(BASE_DIR, legacy.containerId);
    const hasDisk = existsSync(diskPath);

    await db.insert(projects).values({
      id: legacy.id,
      userId: LOCAL_USER_ID,
      containerId: legacy.containerId,
      name: legacy.name,
      description: legacy.description,
      category: legacy.category,
      status: "active",
      diskPath: hasDisk ? diskPath : undefined,
      createdAt: new Date(legacy.createdAt),
      updatedAt: new Date(legacy.updatedAt),
    });

    await db.insert(chatSessions).values({
      projectId: legacy.id,
      containerId: legacy.containerId,
    });

    console.log(
      `[backfill] Imported "${legacy.name}" (container ${legacy.containerId.slice(0, 8)})${hasDisk ? "" : " [no disk files]"}`
    );
    imported++;
  }

  console.log(`\n[backfill] Complete: ${imported} imported, ${skipped} skipped`);

  if (existsSync(BASE_DIR)) {
    try {
      const entries = await fs.readdir(BASE_DIR, { withFileTypes: true });
      const diskIds = entries
        .filter((e) => e.isDirectory() && !e.name.startsWith("."))
        .map((e) => e.name);

      const knownContainers = legacyProjects.map((p) => p.containerId);
      const orphans = diskIds.filter((id) => !knownContainers.includes(id));

      if (orphans.length > 0) {
        console.log(
          `\n[backfill] Found ${orphans.length} orphaned directories in ${BASE_DIR} not tracked in projects.json:`
        );
        for (const orphan of orphans) {
          console.log(`  - ${orphan}`);
        }
        console.log(
          "[backfill] These can be manually imported or cleaned up."
        );
      }
    } catch (err) {
      console.error("[backfill] Error scanning disk:", err);
    }
  }

  await sql.end();
}

backfill().catch((err) => {
  console.error("[backfill] Backfill failed:", err);
  process.exit(1);
});
