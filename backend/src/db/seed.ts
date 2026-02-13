import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { users } from "./schema";
import { eq } from "drizzle-orm";

const LOCAL_USER_ID = "00000000-0000-0000-0000-000000000001";

const connectionString =
  process.env.DATABASE_URL ??
  "postgresql://guru:guru@localhost:5433/guru_db";

const sql = postgres(connectionString, { max: 1 });
const db = drizzle(sql);

async function seed() {
  console.log("[seed] Seeding database...");

  const existing = await db
    .select()
    .from(users)
    .where(eq(users.id, LOCAL_USER_ID))
    .limit(1);

  if (existing.length === 0) {
    await db.insert(users).values({
      id: LOCAL_USER_ID,
      email: "local@guru.dev",
      displayName: "Local User",
    });
    console.log("[seed] Default local user created");
  } else {
    console.log("[seed] Default local user already exists, skipping");
  }

  console.log("[seed] Seeding completed");
  await sql.end();
}

seed().catch((err) => {
  console.error("[seed] Seeding failed:", err);
  process.exit(1);
});
