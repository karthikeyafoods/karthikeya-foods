/**
 * Handover operations: backups restore every row, health reports the
 * operating targets, and migrations stay safe to roll back past.
 * All data is TEST DATA.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { sql } from "drizzle-orm";
import { schema, type Db } from "@/lib/db";
import { jobs } from "@/lib/db/schema";
import { compareFingerprints, expectedMigrations, fingerprint, health } from "@/lib/ops";
import { recordBankReceipt } from "@/lib/store/finance";
import { backup, restore } from "../scripts/lib/backup";
import { freshDb } from "./helpers";
import { paidOrder, readyStore } from "./store-fixture";

let handle: Awaited<ReturnType<typeof freshDb>>;
let owner: Awaited<ReturnType<typeof readyStore>>["owner"];
const NOW = new Date("2026-12-05T12:00:00+05:30");

beforeAll(async () => {
  handle = await freshDb();
  ({ owner } = await readyStore(handle.db));
  await paidOrder(handle.db, [{ sku: "KF-PALLI-100", quantity: 2 }], NOW);
});
afterAll(() => handle.close());

describe("backup and restore", () => {
  it("restores every table with identical contents", async () => {
    const before = await fingerprint(handle.db);
    expect(before.migrations).toBe(expectedMigrations().length);
    expect(before.tables.orders.rows).toBe(1);
    expect(before.tables.finance_events.rows).toBeGreaterThan(0);

    const dump = await handle.pglite!.dumpDataDir("gzip");
    const copy = new PGlite({ loadDataDir: dump });
    const restored = drizzle(copy, { schema }) as unknown as Db;
    try {
      expect(compareFingerprints(before, await fingerprint(restored))).toEqual([]);
      // A changed row is caught even when the counts still agree.
      await restored.execute(sql`update orders set grand_total_paise = grand_total_paise + 1`);
      expect(compareFingerprints(before, await fingerprint(restored))).toEqual(["orders: same row count but different contents"]);
    } finally {
      await copy.close();
    }
  });

  it("backs up to a file, restores only into an empty database, and verifies the result", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "kf-restore-"));
    try {
      const source = `pglite:${path.join(dir, "source")}`;
      const seed = new PGlite(path.join(dir, "source"), { loadDataDir: await handle.pglite!.dumpDataDir("gzip") });
      await seed.close();

      const file = path.join(dir, "kf-test.tar.gz");
      const manifest = await backup(source, file);
      expect(JSON.parse(readFileSync(`${file}.json`, "utf8")).fingerprint).toEqual(manifest.fingerprint);

      const result = await restore(file, `pglite:${path.join(dir, "restored")}`);
      expect(result.differences).toEqual([]);
      expect(result.rows).toBeGreaterThan(0);

      await expect(restore(file, source)).rejects.toThrow(/not empty/);
      expect(readdirSync(dir).sort()).toEqual(["kf-test.tar.gz", "kf-test.tar.gz.json", "restored", "source"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("health", () => {
  it("is ok when migrations are current and nothing is waiting", async () => {
    const report = await health(handle.db, NOW);
    expect(report.checks.migrations).toEqual({ expected: expectedMigrations().length, applied: expectedMigrations().length, state: "current" });
    expect(report.checks.reconciliation).toEqual({ unsettledOlderThan3Days: 0, unmatchedDeposits: 0, openDiscrepancies: 0 });
  });

  it("asks for attention when jobs are overdue or reconciliation falls behind", async () => {
    await handle.db.insert(jobs).values({ kind: "test.noop", payload: {}, runAt: new Date(NOW.getTime() - 5 * 60_000) });
    expect(await recordBankReceipt(handle.db, owner, { reference: "TEST-UTR-H", effectiveDate: "2026-12-05", amountPaise: 1_000 })).toMatchObject({ ok: true });
    const later = new Date(NOW.getTime() + 4 * 86_400_000);
    const report = await health(handle.db, later);
    expect(report.status).toBe("attention");
    expect(report.checks.jobs.overdue).toBeGreaterThanOrEqual(1);
    expect(report.checks.reconciliation.unmatchedDeposits).toBe(1);
    // The web capture from the fixture has had no payout for over 3 days.
    expect(report.checks.reconciliation.unsettledOlderThan3Days).toBe(1);
    expect(report.problems.join(" ")).toMatch(/scheduler/);
  });

  it("is down when the database is behind this release", async () => {
    const copy = new PGlite({ loadDataDir: await handle.pglite!.dumpDataDir("gzip") });
    const db = drizzle(copy, { schema }) as unknown as Db;
    try {
      await db.execute(sql`delete from drizzle.__drizzle_migrations where id = (select max(id) from drizzle.__drizzle_migrations)`);
      const report = await health(db, NOW);
      expect(report.status).toBe("down");
      expect(report.checks.migrations.state).toBe("behind");
    } finally {
      await copy.close();
    }
  });
});

describe("migrations", () => {
  // Additive migrations let the previous release keep running against the
  // new schema, which is what makes an application rollback safe.
  const DESTRUCTIVE = /\b(drop\s+(table|column|type|schema)|rename\s+(column|to)|set\s+data\s+type|alter\s+column\s+\S+\s+type)\b/i;
  const folder = path.join(process.cwd(), "drizzle");

  it("are additive unless a destructive step is marked as reviewed", () => {
    const offenders = readdirSync(folder)
      .filter((name) => name.endsWith(".sql"))
      .flatMap((name) =>
        readFileSync(path.join(folder, name), "utf8")
          .split("\n")
          .filter((line) => DESTRUCTIVE.test(line) && !/--\s*destructive: reviewed/i.test(line))
          .map((line) => `${name}: ${line.trim()}`),
      );
    expect(offenders).toEqual([]);
  });
});
