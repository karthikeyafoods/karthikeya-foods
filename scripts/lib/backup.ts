/**
 * Backup and restore for both database kinds:
 * - PostgreSQL (staging, production): pg_dump / pg_restore, custom format.
 *   The PostgreSQL client tools must be on PATH, at the server's major version or newer.
 * - Embedded PGlite (development): a gzipped copy of the data directory.
 *
 * Every backup gets a manifest (<file>.json) with the fingerprint of what was
 * backed up, so a restore can prove it brought back every row.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { openDatabase, type Db } from "../../src/lib/db";
import { libpqTls } from "../../src/lib/db/tls";
import { compareFingerprints, fingerprint, release, totalRows, type Fingerprint } from "../../src/lib/ops";

export type Manifest = {
  createdAt: string;
  release: string;
  kind: "postgres" | "pglite";
  fingerprint: Fingerprint;
};

const isPglite = (url: string) => url.startsWith("pglite:");

/** Connection details for the pg tools, with the password kept out of the process list. */
function pgArgs(url: string): { args: string[]; env: NodeJS.ProcessEnv } {
  const parsed = new URL(url);
  const env: NodeJS.ProcessEnv = { ...process.env, ...libpqTls() };
  if (parsed.password) env.PGPASSWORD = decodeURIComponent(parsed.password);
  parsed.password = "";
  return { args: ["--dbname", parsed.toString()], env };
}

function run(tool: string, args: string[], env: NodeJS.ProcessEnv) {
  const result = spawnSync(tool, args, { env, stdio: ["ignore", "inherit", "inherit"] });
  if (result.error) {
    throw new Error(`${tool} could not start (${result.error.message}). Install the PostgreSQL client tools and put them on PATH.`);
  }
  if (result.status !== 0) throw new Error(`${tool} failed with exit code ${result.status}.`);
}

async function withDb<T>(url: string, work: (db: Db) => Promise<T>): Promise<T> {
  const handle = openDatabase(url);
  try {
    return await work(handle.db);
  } finally {
    await handle.close();
  }
}

/** Back up the database at `url` to `file`; writes `file.json` alongside. */
export async function backup(url: string, file: string): Promise<Manifest> {
  mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const print = await withDb(url, fingerprint);
  if (isPglite(url)) {
    const client = new PGlite(path.resolve(url.slice("pglite:".length)));
    try {
      await client.waitReady;
      const dump = await client.dumpDataDir("gzip");
      writeFileSync(file, Buffer.from(await dump.arrayBuffer()));
    } finally {
      await client.close();
    }
  } else {
    const { args, env } = pgArgs(url);
    run("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", "--file", file, ...args], env);
  }
  const manifest: Manifest = { createdAt: new Date().toISOString(), release: release(), kind: isPglite(url) ? "pglite" : "postgres", fingerprint: print };
  writeFileSync(`${file}.json`, JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

/** True when the target has no application tables (restores never overwrite data). */
async function isEmpty(url: string): Promise<boolean> {
  if (isPglite(url)) {
    const dir = path.resolve(url.slice("pglite:".length));
    return !existsSync(dir) || readdirSync(dir).length === 0;
  }
  return withDb(url, async (db) => {
    const result = await db.execute(sql`select count(*)::int as n from information_schema.tables where table_schema in ('public', 'drizzle')`);
    const rows = (result as unknown as { rows: Array<{ n: number }> }).rows;
    return Number(rows[0].n) === 0;
  });
}

export type RestoreResult = { fingerprint: Fingerprint; differences: string[] | null; rows: number };

/**
 * Restore `file` into the EMPTY database at `target`, then fingerprint it and
 * compare with the manifest (if one is beside the file).
 */
export async function restore(file: string, target: string): Promise<RestoreResult> {
  if (!existsSync(file)) throw new Error(`No backup at ${file}.`);
  if (!(await isEmpty(target))) {
    throw new Error("The target database is not empty. Restore into a new, empty database, check it, then point DATABASE_URL at it.");
  }
  const manifestPath = `${file}.json`;
  const manifest = existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest) : null;
  if (isPglite(target)) {
    if (manifest && manifest.kind !== "pglite") throw new Error("This is a PostgreSQL backup; restore it into a PostgreSQL database.");
    const dir = path.resolve(target.slice("pglite:".length));
    mkdirSync(dir, { recursive: true });
    const client = new PGlite(dir, { loadDataDir: new Blob([readFileSync(file)]) });
    await client.waitReady;
    await client.close();
  } else {
    if (manifest && manifest.kind !== "postgres") throw new Error("This is an embedded-database backup; restore it into pglite:<folder>.");
    const { args, env } = pgArgs(target);
    run("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", ...args, file], env);
  }
  const print = await withDb(target, fingerprint);
  return { fingerprint: print, differences: manifest ? compareFingerprints(manifest.fingerprint, print) : null, rows: totalRows(print) };
}

export function defaultBackupFile(appEnv: string, url: string, now = new Date()): string {
  const stamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return path.join("backups", `kf-${appEnv}-${stamp}.${isPglite(url) ? "tar.gz" : "dump"}`);
}

/** Read `--name value` from argv. */
export function option(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
}
