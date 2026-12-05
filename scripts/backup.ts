/**
 * npm run db:backup [-- --file backups/name.dump]
 * Backs up DATABASE_URL and writes a manifest beside the file.
 */
import { env } from "../src/lib/env";
import { totalRows } from "../src/lib/ops";
import { backup, defaultBackupFile, option } from "./lib/backup";

// Fails unless main() finishes: a stalled database call must not look like success.
process.exitCode = 1;

async function main() {
  const { appEnv, databaseUrl } = env();
  const file = option(process.argv, "file") ?? defaultBackupFile(appEnv, databaseUrl);
  console.log(`Backing up the ${appEnv} database to ${file}…`);
  const manifest = await backup(databaseUrl, file);
  console.log(`Done: ${Object.keys(manifest.fingerprint.tables).length} tables, ${totalRows(manifest.fingerprint)} rows, ${manifest.fingerprint.migrations} migrations.`);
  console.log(`Manifest: ${file}.json. Keep both files together, off this server.`);
  if (process.exitCode === 1) process.exitCode = 0;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
