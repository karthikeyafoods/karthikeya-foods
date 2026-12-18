/**
 * Operations: what a backup must preserve, and whether the running service is
 * healthy. Used by /api/health and the backup, restore and drill scripts.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import type { Db } from "./db";
import { env } from "./env";
import { istDate } from "./store/common";

type Row = Record<string, unknown>;
const rows = (result: unknown): Row[] => ((result as { rows?: Row[] }).rows ?? (result as Row[]));

/** Migrations this release expects, oldest first. */
export function expectedMigrations(): string[] {
  const journal = JSON.parse(readFileSync(path.join(process.cwd(), "drizzle", "meta", "_journal.json"), "utf8")) as {
    entries: Array<{ tag: string }>;
  };
  return journal.entries.map((entry) => entry.tag);
}

/** How many migrations the database has applied (0 if it has never been migrated). */
export async function appliedMigrations(db: Db): Promise<number> {
  const [found] = rows(await db.execute(sql`select to_regclass('drizzle.__drizzle_migrations') is not null as present`));
  if (!found?.present) return 0;
  const [row] = rows(await db.execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`));
  return Number(row?.n ?? 0);
}

export type Fingerprint = {
  migrations: number;
  tables: Record<string, { rows: number; checksum: string }>;
};

/**
 * Row count and a content checksum for every table. Two databases with the
 * same fingerprint hold the same data, so a restore can be proved complete.
 */
export async function fingerprint(db: Db): Promise<Fingerprint> {
  return db.transaction(async (tx) => {
    // Timestamps are compared as UTC text whatever the server's setting.
    await tx.execute(sql`set local timezone to 'UTC'`);
    const names = rows(
      await tx.execute(
        sql`select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`,
      ),
    ).map((row) => String(row.name));
    const tables: Fingerprint["tables"] = {};
    for (const name of names) {
      const [row] = rows(
        await tx.execute(
          sql`select count(*)::int as n, md5(coalesce(string_agg(t::text, E'\n' order by t::text), '')) as h from ${sql.identifier(name)} t`,
        ),
      );
      tables[name] = { rows: Number(row.n), checksum: String(row.h) };
    }
    return { migrations: await appliedMigrations(tx as unknown as Db), tables };
  });
}

/** What differs between two fingerprints, in words. Empty means identical. */
export function compareFingerprints(expected: Fingerprint, actual: Fingerprint): string[] {
  const differences: string[] = [];
  if (expected.migrations !== actual.migrations) differences.push(`migrations: ${expected.migrations} expected, ${actual.migrations} found`);
  for (const name of new Set([...Object.keys(expected.tables), ...Object.keys(actual.tables)])) {
    const a = expected.tables[name];
    const b = actual.tables[name];
    if (!a) differences.push(`${name}: not in the backup`);
    else if (!b) differences.push(`${name}: missing after restore`);
    else if (a.rows !== b.rows) differences.push(`${name}: ${a.rows} rows expected, ${b.rows} found`);
    else if (a.checksum !== b.checksum) differences.push(`${name}: same row count but different contents`);
  }
  return differences;
}

export function totalRows(print: Fingerprint): number {
  return Object.values(print.tables).reduce((sum, table) => sum + table.rows, 0);
}

/** Release identifier shown by /api/health, so a rollback can be confirmed. */
export function release(): string {
  return process.env.APP_RELEASE || (process.env.RAILWAY_GIT_COMMIT_SHA ?? process.env.VERCEL_GIT_COMMIT_SHA)?.slice(0, 12) || "unversioned";
}

export type Health = {
  status: "ok" | "attention" | "down";
  checks: {
    migrations: { expected: number; applied: number; state: "current" | "behind" | "ahead" };
    jobs: { overdue: number; failed: number; stuck: number; oldestDueAt: string | null };
    reconciliation: { unsettledOlderThan3Days: number; unmatchedDeposits: number; openDiscrepancies: number };
    /** "resend" when customer email is sent; "not_configured" when it is only recorded. */
    email: "resend" | "not_configured";
    /** "razorpay" (live or test keys), "test_gateway" (development) or "not_configured" (checkout refuses orders). */
    payments: "razorpay" | "test_gateway" | "not_configured";
  };
  problems: string[];
};

/**
 * Checks behind the operating targets: paid orders visible within a minute
 * (the scheduler and its jobs keep up), and daily reconciliation (nothing left
 * unsettled or unmatched for long).
 */
export async function health(db: Db, now = new Date()): Promise<Health> {
  const expected = expectedMigrations().length;
  const applied = await appliedMigrations(db);
  const migrationState = applied === expected ? "current" : applied < expected ? "behind" : "ahead";
  const overdueBefore = new Date(now.getTime() - 2 * 60_000).toISOString();
  const [jobRow] = rows(
    await db.execute(sql`
      select
        count(*) filter (where status = 'queued' and run_at < ${overdueBefore}::timestamptz)::int as overdue,
        count(*) filter (where status = 'failed')::int as failed,
        count(*) filter (where status = 'running' and locked_until < ${now.toISOString()}::timestamptz)::int as stuck,
        min(run_at) filter (where status = 'queued' and run_at < ${overdueBefore}::timestamptz) as oldest
      from jobs`),
  );
  const cutoff = istDate(now.getTime() - 3 * 86_400_000);
  const [recon] = rows(
    await db.execute(sql`
      select
        (select count(*)::int from finance_events
          where kind in ('capture', 'refund') and payout_reference is null and effective_date < ${cutoff}::date) as unsettled,
        (select count(*)::int from finance_events e
          where e.kind = 'bank_receipt' and e.payout_reference is null and e.reversal_of is null
            and not exists (select 1 from finance_events r where r.reversal_of = e.id)) as unmatched,
        (select count(*)::int from finance_discrepancies where status = 'open') as discrepancies`),
  );
  const checks: Health["checks"] = {
    migrations: { expected, applied, state: migrationState },
    jobs: {
      overdue: Number(jobRow.overdue),
      failed: Number(jobRow.failed),
      stuck: Number(jobRow.stuck),
      oldestDueAt: jobRow.oldest ? new Date(jobRow.oldest as string).toISOString() : null,
    },
    reconciliation: {
      unsettledOlderThan3Days: Number(recon.unsettled),
      unmatchedDeposits: Number(recon.unmatched),
      openDiscrepancies: Number(recon.discrepancies),
    },
    email: env().email ? "resend" : "not_configured",
    payments: env().razorpay ? "razorpay" : env().appEnv === "development" || env().appEnv === "test" ? "test_gateway" : "not_configured",
  };
  const problems: string[] = [];
  if (migrationState === "behind") problems.push(`Database is ${expected - applied} migration(s) behind this release: run npm run db:migrate.`);
  if (migrationState === "ahead") problems.push("Database has migrations this release does not know (expected after a rollback; see the rollback runbook).");
  if (checks.jobs.overdue) problems.push(`${checks.jobs.overdue} job(s) overdue: is the scheduler calling /api/cron/tick every minute?`);
  if (checks.email === "not_configured" && (env().appEnv === "staging" || env().appEnv === "production")) {
    problems.push("Email is not set up (RESEND_API_KEY, EMAIL_FROM): customer codes and order emails are recorded but not sent.");
  }
  if (checks.jobs.stuck) problems.push(`${checks.jobs.stuck} job(s) stopped mid-run; they are retried automatically on the next scheduler call.`);
  if (checks.payments === "not_configured") problems.push("Online payment is not set up (RAZORPAY_*): checkout refuses new orders.");
  if (checks.jobs.failed) problems.push(`${checks.jobs.failed} job(s) failed after every retry.`);
  if (checks.reconciliation.unsettledOlderThan3Days) problems.push(`${checks.reconciliation.unsettledOlderThan3Days} gateway capture(s) or refund(s) not in a payout after 3 days.`);
  if (checks.reconciliation.unmatchedDeposits) problems.push(`${checks.reconciliation.unmatchedDeposits} bank deposit(s) not matched to a payout.`);
  if (checks.reconciliation.openDiscrepancies) problems.push(`${checks.reconciliation.openDiscrepancies} open discrepancy(ies).`);
  return { status: migrationState === "behind" ? "down" : problems.length ? "attention" : "ok", checks, problems };
}
