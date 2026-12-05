/** Apply pending migrations to DATABASE_URL. Run as a deployment step. */
import { openDatabase } from "../src/lib/db";
import { env } from "../src/lib/env";

async function main() {
  const { appEnv, databaseUrl } = env();
  const handle = openDatabase(databaseUrl);
  console.log(`Migrating ${appEnv} database…`);
  await handle.migrate();
  await handle.close();
  console.log("Migrations applied.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
