// ============================================================
// DATABASE CONNECTION — Managed by platform, DO NOT MODIFY
// ============================================================
// The platform automatically:
// - Sets DATABASE_URL
// - Creates project-specific schema
// - Configures search_path for isolation
// ============================================================

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const DATABASE_URL = process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/december";

const sql = postgres(DATABASE_URL, {
  max: 5,
  idle_timeout: 20,
});

export const db = drizzle(sql, { schema });
