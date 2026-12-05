/** Load the first-batch draft catalogue into DATABASE_URL. Safe to re-run. */
import { seedCatalogue } from "../src/lib/catalogue-seed";
import { openDatabase } from "../src/lib/db";
import { env } from "../src/lib/env";

async function main() {
  const handle = openDatabase(env().databaseUrl);
  await handle.migrate();
  const result = await seedCatalogue(handle.db);
  await handle.close();
  if (!result.ok) throw new Error(result.message);
  const rejected = result.results.filter((row) => !row.ok);
  if (rejected.length) {
    console.error(JSON.stringify(rejected, null, 2));
    throw new Error("Seed rows were rejected.");
  }
  console.log(`Seeded ${result.created} new draft packs in the ${env().appEnv} database (${result.results.length - result.created} already present).`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
