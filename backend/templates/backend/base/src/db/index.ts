import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const DATABASE_URL = process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/december";

// Each project uses its own schema prefix for isolation
const schemaName = process.env.PROJECT_SCHEMA || "public";

const sql = postgres(DATABASE_URL, {
  max: 5,
});

export const db = drizzle(sql, { schema });
export { sql };
