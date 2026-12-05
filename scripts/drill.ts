/**
 * npm run db:drill -- --scratch <empty database URL> [--report drill.md]
 * The restore drill: back up DATABASE_URL, restore it into the scratch
 * database, prove they match, and print a short report to attach as evidence.
 */
import { tmpdir } from "node:os";
import path from "node:path";
import { writeFileSync } from "node:fs";
import { env } from "../src/lib/env";
import { totalRows } from "../src/lib/ops";
import { backup, defaultBackupFile, option, restore } from "./lib/backup";

// Fails unless main() finishes: a stalled database call must not look like success.
process.exitCode = 1;

async function main() {
  const { appEnv, databaseUrl } = env();
  const scratch = option(process.argv, "scratch");
  if (!scratch) throw new Error("Give an empty scratch database: npm run db:drill -- --scratch <URL>");
  if (scratch === databaseUrl) throw new Error("The scratch database must not be DATABASE_URL.");
  const started = Date.now();
  const file = option(process.argv, "file") ?? path.join(tmpdir(), path.basename(defaultBackupFile(appEnv, databaseUrl)));
  const manifest = await backup(databaseUrl, file);
  const backedUp = Date.now();
  const result = await restore(file, scratch);
  const finished = Date.now();
  const passed = result.differences !== null && result.differences.length === 0;
  const tables = Object.entries(manifest.fingerprint.tables);
  const report = [
    `# Restore drill: ${appEnv}`,
    "",
    `- When: ${new Date(started).toISOString()}`,
    `- Release: ${manifest.release}`,
    `- Backup: ${path.basename(file)} (${manifest.kind}), ${((backedUp - started) / 1000).toFixed(1)} s`,
    `- Restore into an empty database: ${((finished - backedUp) / 1000).toFixed(1)} s`,
    `- Tables: ${tables.length}; rows: ${totalRows(manifest.fingerprint)}; migrations: ${manifest.fingerprint.migrations}`,
    `- Result: ${passed ? "PASSED. Every table's row count and contents match" : `FAILED\n${(result.differences ?? ["no manifest"]).map((line) => `  - ${line}`).join("\n")}`}`,
    "",
    "| Table | Rows | Matches |",
    "|---|---|---|",
    ...tables.map(([name, table]) => `| ${name} | ${table.rows} | ${result.fingerprint.tables[name]?.checksum === table.checksum ? "yes" : "NO"} |`),
    "",
  ].join("\n");
  console.log(report);
  const reportFile = option(process.argv, "report");
  if (reportFile) writeFileSync(reportFile, report);
  if (!passed) process.exit(2);
  if (process.exitCode === 1) process.exitCode = 0;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
