/**
 * npm run db:restore -- --file <backup> --to <empty database URL>
 * Restores into a new, empty database (never over existing data) and checks
 * every table against the backup's manifest. --to defaults to DATABASE_URL.
 */
import { env } from "../src/lib/env";
import { option, restore } from "./lib/backup";

// Fails unless main() finishes: a stalled database call must not look like success.
process.exitCode = 1;

async function main() {
  const file = option(process.argv, "file");
  if (!file) throw new Error("Give the backup: npm run db:restore -- --file backups/<name> --to <empty database URL>");
  const target = option(process.argv, "to") ?? env().databaseUrl;
  console.log(`Restoring ${file} into an empty database…`);
  const result = await restore(file, target);
  console.log(`Restored ${Object.keys(result.fingerprint.tables).length} tables, ${result.rows} rows, ${result.fingerprint.migrations} migrations.`);
  if (result.differences === null) {
    console.log("No manifest beside the backup, so the contents could not be checked.");
  } else if (result.differences.length) {
    console.error("The restore does NOT match the backup:");
    for (const line of result.differences) console.error(`  - ${line}`);
    process.exit(2);
  } else {
    console.log("Verified: every table matches the backup's manifest (row counts and contents).");
  }
  if (process.exitCode === 1) process.exitCode = 0;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
