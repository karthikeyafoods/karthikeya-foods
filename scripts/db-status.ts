/** npm run db:status: migrations applied versus this release, plus the health checks. */
import { openDatabase } from "../src/lib/db";
import { env } from "../src/lib/env";
import { expectedMigrations, health, release } from "../src/lib/ops";

async function main() {
  const { appEnv, databaseUrl } = env();
  const handle = openDatabase(databaseUrl);
  try {
    const report = await health(handle.db);
    const tags = expectedMigrations();
    console.log(`Environment: ${appEnv}; release: ${release()}`);
    console.log(`Migrations: ${report.checks.migrations.applied} applied, ${tags.length} in this release (latest ${tags.at(-1)}): ${report.checks.migrations.state}`);
    console.log(`Status: ${report.status}`);
    for (const problem of report.problems) console.log(`  - ${problem}`);
  } finally {
    await handle.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
