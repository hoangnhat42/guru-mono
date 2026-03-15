import { pgClient } from "./index";

/** Convert containerId (UUID) to a valid Postgres schema name */
export function toSchemaName(containerId: string): string {
  return "project_" + containerId.replaceAll("-", "_");
}

/**
 * Provision a per-project Postgres schema.
 * Called when a new project is created.
 */
export async function provisionProjectSchema(containerId: string): Promise<void> {
  const schema = toSchemaName(containerId);
  // Validate: only alphanumeric + underscores (derived from UUID, always safe)
  if (!/^project_[a-f0-9_]+$/i.test(schema)) {
    throw new Error(`Invalid schema name derived from containerId: ${schema}`);
  }
  await pgClient.unsafe(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
  console.log(`[projectDb] Provisioned schema: ${schema}`);
}

/**
 * Drop a per-project Postgres schema and all its tables.
 * Called when a project is deleted.
 */
export async function dropProjectSchema(containerId: string): Promise<void> {
  const schema = toSchemaName(containerId);
  if (!/^project_[a-f0-9_]+$/i.test(schema)) return;
  await pgClient.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  console.log(`[projectDb] Dropped schema: ${schema}`);
}

/**
 * Returns a plain DATABASE_URL (no search_path options — the `postgres` npm
 * package ignores the `options` connection-string parameter).
 * Schema isolation is handled via:
 *   - Runtime: `postgres(url, { connection: { search_path: '...' } })` in db/index.ts
 *   - Migrations: `schemaFilter` in drizzle.config.ts
 */
export function getProjectDbUrl(containerId: string): string {
  const base =
    process.env.DATABASE_URL ?? "postgresql://guru:guru@localhost:5433/guru_db";
  return base.split("?")[0];
}
