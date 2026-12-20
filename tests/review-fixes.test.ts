/**
 * Regressions found in the end-to-end review (20 Dec 2026).
 * Every SKU, lot and date here is TEST DATA.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StaffIdentity } from "@/lib/auth/staff";
import { isCalendarDate, istDate, lotDateProblem } from "@/lib/store/common";
import { receiveLot } from "@/lib/store/inventory";
import { freshDb } from "./helpers";
import { readyStore } from "./store-fixture";

describe("dates", () => {
  it("accepts only real calendar dates", () => {
    for (const ok of ["2027-02-28", "2028-02-29", "2026-12-31"]) expect(isCalendarDate(ok)).toBe(true);
    for (const bad of ["2027-02-29", "2027-02-31", "2027-13-01", "2027-00-10", "2027-04-31", "27-01-01", "2027-1-1", "", null, 20270101]) expect(isCalendarDate(bad)).toBe(false);
  });

  it("explains impossible lot dates", () => {
    expect(lotDateProblem("2026-12-01", "2027-06-01", "2026-12-20")).toBeNull();
    expect(lotDateProblem(null, "2027-06-01", "2026-12-20")).toBeNull();
    expect(lotDateProblem("2026-12-21", "2027-06-01", "2026-12-20")).toMatch(/future/);
    expect(lotDateProblem("2026-12-10", "2026-11-01", "2026-12-20")).toMatch(/after the packed-on/);
    expect(lotDateProblem("2026-12-10", "2026-12-10", "2026-12-20")).toMatch(/after the packed-on/);
  });
});

describe("receiving lots", () => {
  let handle: Awaited<ReturnType<typeof freshDb>>;
  let owner: StaffIdentity;
  beforeAll(async () => {
    handle = await freshDb();
    owner = (await readyStore(handle.db)).owner;
  });
  afterAll(() => handle.close());

  it("refuses impossible dates instead of failing in the database", async () => {
    const base = { sku: "KF-PALLI-100", quantity: 5 };
    expect(await receiveLot(handle.db, owner, { ...base, lotCode: "TEST-BAD-1", packedOn: "2026-12-10", bestBefore: "2027-02-31" })).toMatchObject({ ok: false, code: "invalid_fields" });
    expect(await receiveLot(handle.db, owner, { ...base, lotCode: "TEST-BAD-2", packedOn: "2026-12-10", bestBefore: "2026-11-01" })).toMatchObject({ ok: false, code: "invalid_dates" });
    const tomorrow = istDate(Date.now() + 86_400_000);
    expect(await receiveLot(handle.db, owner, { ...base, lotCode: "TEST-BAD-3", packedOn: tomorrow, bestBefore: "2099-01-01" })).toMatchObject({ ok: false, code: "invalid_dates" });
    expect(await receiveLot(handle.db, owner, { ...base, lotCode: "TEST-GOOD-1", packedOn: "2026-12-10", bestBefore: "2027-06-10" })).toMatchObject({ ok: true });
  });
});
