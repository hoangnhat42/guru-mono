import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString =
  process.env.DATABASE_URL ??
  "postgresql://guru:guru@localhost:5433/guru_db";

const sql = postgres(connectionString, {
  max: 5,
  idle_timeout: 30,
  connect_timeout: 10,
  max_lifetime: 60 * 30,
});

export const db = drizzle(sql, { schema });

export { sql as pgClient };
