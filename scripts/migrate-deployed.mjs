/**
 * Runs when the container starts: applies pending migrations to DATABASE_URL.
 * Plain JavaScript so it needs no build tools. An advisory lock makes
 * overlapping deploys wait for each other instead of migrating twice.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const url = process.env.DATABASE_URL ?? "";
if (!/^postgres(ql)?:\/\//.test(url)) {
  console.error("DATABASE_URL must be a PostgreSQL URL (postgres://…).");
  process.exit(1);
}
const LOCK = 7_231_001;
const pool = new pg.Pool({ connectionString: url, max: 1 });
const client = await pool.connect();
try {
  await client.query("select pg_advisory_lock($1)", [LOCK]);
  await migrate(drizzle(client), { migrationsFolder: "drizzle" });
  console.log("Migrations are up to date.");
} catch (error) {
  console.error("Migration failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.query("select pg_advisory_unlock($1)", [LOCK]).catch(() => {});
  client.release();
  await pool.end();
}
if (process.exitCode) process.exit(process.exitCode);
