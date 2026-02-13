import { migrate } from "drizzle-orm/postgres-js/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import path from "path";

const connectionString =
  process.env.DATABASE_URL ??
  "postgresql://guru:guru@localhost:5433/guru_db";

const sql = postgres(connectionString, { max: 1 });
const db = drizzle(sql);

async function runMigrations() {
  console.log("[migrate] Running migrations...");

  const migrationsFolder = path.join(import.meta.dir, "../../drizzle");

  await migrate(db, { migrationsFolder });

  console.log("[migrate] Migrations completed successfully");
  await sql.end();
}

runMigrations().catch((err) => {
  console.error("[migrate] Migration failed:", err);
  process.exit(1);
});
