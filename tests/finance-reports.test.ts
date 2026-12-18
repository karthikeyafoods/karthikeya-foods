/**
 * Phase 10: expenses by category and store, the profit-and-loss view, and
 * supplier payments in cash. Income is recognised once.
 * Every account, amount and reference is TEST DATA.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createStaff, staffIdentity, type StaffIdentity } from "@/lib/auth/staff";
import { staffUsers } from "@/lib/db/schema";
import { draftPrice, publishPrice, staffCatalogue } from "@/lib/catalogue-store";
import { listExpenses, recordCollection, recordSpend, reverseEvent, setUnitCost } from "@/lib/store/finance";
import { createLocation } from "@/lib/store/locations";
import { paySupplier, saveSupplier } from "@/lib/store/purchasing";
import { buildReport } from "@/lib/store/reports";
import { createTradeOrder, saveTradeAccount } from "@/lib/store/trade";
import { freshDb } from "./helpers";
import { readyStore } from "./store-fixture";

const now = new Date("2026-12-10T06:00:00Z");
const period = { from: "2026-12-01", to: "2026-12-31", channel: null, sku: null, campaign: null };
let handle: Awaited<ReturnType<typeof freshDb>>;
let owner: StaffIdentity;
let accountant: StaffIdentity;
let storeId: string;

beforeAll(async () => {
  handle = await freshDb();
  const { owner: created } = await readyStore(handle.db);
  const [row] = await handle.db.select().from(staffUsers).where(eq(staffUsers.id, created.id));
  owner = await staffIdentity(handle.db, row);
  accountant = await createStaff(handle.db, { email: "accounts@kf.test", name: "TEST Accounts", role: "accountant", password: "a-long-test-password" }, owner);
  const place = await createLocation(handle.db, owner, { code: "test-store-f", name: "TEST Store F", kind: "store", pin: "500001", invoicePrefix: "TSF" }, now);
  if (!place.ok) throw new Error("location");
  storeId = place.location.id;
});
afterAll(() => handle.close());

describe("expenses", () => {
  it("records expenses by category and store, and nets out reversals", async () => {
    expect(await recordSpend(handle.db, accountant, { kind: "expense", category: "TEST-made-up", effectiveDate: "2026-12-05", amountPaise: 100 })).toMatchObject({ ok: false, code: "invalid_fields" });
    expect(await recordSpend(handle.db, accountant, { kind: "expense", category: "other", effectiveDate: "2026-12-05", amountPaise: 100 })).toMatchObject({ ok: false, code: "invalid_fields" });
    expect(await recordSpend(handle.db, accountant, { kind: "expense", category: "rent", locationCode: "NOWHERE", effectiveDate: "2026-12-05", amountPaise: 100 })).toMatchObject({ ok: false, code: "not_found" });

    expect(await recordSpend(handle.db, accountant, { kind: "expense", category: "rent", locationCode: "test-store-f", effectiveDate: "2026-12-05", amountPaise: 1_500_000, reference: "TEST-RENT-DEC", memo: "TEST rent" })).toEqual({ ok: true, reference: "expense:TEST-RENT-DEC" });
    expect(await recordSpend(handle.db, accountant, { kind: "expense", category: "rent", effectiveDate: "2026-12-05", amountPaise: 1, reference: "TEST-RENT-DEC" })).toMatchObject({ ok: false, code: "duplicate_reference" });
    await recordSpend(handle.db, accountant, { kind: "expense", category: "utilities", effectiveDate: "2026-12-06", amountPaise: 300_000, reference: "TEST-POWER", memo: "TEST power" });
    await recordSpend(handle.db, accountant, { kind: "expense", category: "utilities", effectiveDate: "2026-12-07", amountPaise: 99_900, reference: "TEST-WRONG", memo: "TEST typo" });
    // Older callers without a category still work, filed under "other".
    await recordSpend(handle.db, accountant, { kind: "expense", effectiveDate: "2026-11-30", amountPaise: 5_000, memo: "TEST November" });
    expect(await reverseEvent(handle.db, accountant, { reference: "expense:TEST-WRONG", reason: "TEST entered twice" })).toEqual({ ok: true });

    const all = await listExpenses(handle.db, { from: "2026-12-01", to: "2026-12-31" }, { all: true, locationIds: [] });
    expect(all.totalPaise).toBe(1_800_000);
    expect(all.byCategory).toEqual({ rent: 1_500_000, utilities: 300_000 });
    expect(all.byStore).toEqual({ "TEST-STORE-F": 1_500_000, COMPANY: 300_000 });
    expect(all.expenses.find((row) => row.reference === "expense:TEST-WRONG")).toMatchObject({ reversed: true });
    expect(all.expenses.find((row) => row.reference === "expense:TEST-WRONG:reversal")).toMatchObject({ reversal: true, category: "utilities", amountPaise: -99_900 });

    expect((await listExpenses(handle.db, { from: "2026-12-01", to: "2026-12-31", category: "rent" }, { all: true, locationIds: [] })).totalPaise).toBe(1_500_000);
    expect((await listExpenses(handle.db, { from: "2026-12-01", to: "2026-12-31", locationCode: "TEST-STORE-F" }, { all: true, locationIds: [] })).totalPaise).toBe(1_500_000);
    // Store-scoped staff see only their stores' expenses, never company-wide ones.
    expect((await listExpenses(handle.db, { from: "2026-12-01", to: "2026-12-31" }, { all: false, locationIds: [storeId] })).totalPaise).toBe(1_500_000);
    expect((await listExpenses(handle.db, { from: "2026-12-01", to: "2026-12-31" }, { all: false, locationIds: [] })).expenses).toEqual([]);
  });
});

describe("profit and loss", () => {
  it("counts income once, leaves cash movements out, and flags missing costs", async () => {
    const row = (await staffCatalogue(handle.db, true)).find((item) => item.slug === "palli-karam-podi")!;
    const price = await draftPrice(handle.db, owner, "KF-PALLI-100", { baseRevision: row.packs[0].latestPrice!.revision, mrpPaise: 13_900, sellingPricePaise: 12_900, tradeRatePaise: 10_425, note: "TEST trade price" });
    if (!price.ok) throw new Error(price.message);
    await publishPrice(handle.db, owner, "KF-PALLI-100", price.revision);
    await saveTradeAccount(handle.db, accountant, { code: "test-shop", name: "TEST Shop", kind: "retailer", creditLimitPaise: 100_000, paymentTermsDays: 7 }, { create: true });
    const sale = await createTradeOrder(handle.db, accountant, { accountCode: "TEST-SHOP", clientReference: "TEST-PO-F1", lines: [{ sku: "KF-PALLI-100", quantity: 4 }] }, now);
    if (!sale.ok) throw new Error(sale.message);

    const before = await buildReport(handle.db, "pnl", period, now);
    const sales = await buildReport(handle.db, "sales", period, now);
    const net = (sales.values as { total: { netMerchandiseSalesPaise: number } }).total.netMerchandiseSalesPaise;
    expect(net).toBeGreaterThan(0);
    expect(before.values).toMatchObject({ netMerchandiseSalesPaise: net, productCostPaise: 0, expensesPaise: 1_800_000, expensesByCategory: { rent: 1_500_000, utilities: 300_000 } });
    expect(before.coverage.costsComplete).toBe(false);
    expect(before.coverage.gaps.join(" ")).toContain("no product cost for KF-PALLI-100");

    // Collecting the invoice and paying a supplier move cash; neither is income or expense again.
    await recordCollection(handle.db, accountant, sale.reference, { amountPaise: 41_700, effectiveDate: "2026-12-12", receiptReference: "TESTUTR-F1" });
    await saveSupplier(handle.db, accountant, { code: "test-mill", name: "TEST Mill" }, { create: true });
    expect(await paySupplier(handle.db, accountant, { supplierCode: "TEST-MILL", amountPaise: 50_000, paidOn: "2026-12-13", method: "bank", reference: "TESTUTR-S1" })).toMatchObject({ ok: true });
    await setUnitCost(handle.db, owner, { sku: "KF-PALLI-100", unitCostPaise: 6_000, effectiveFrom: "2026-12-01" });

    const after = await buildReport(handle.db, "pnl", period, now);
    expect(after.coverage.costsComplete).toBe(true);
    expect(after.values).toMatchObject({ netMerchandiseSalesPaise: net, productCostPaise: 24_000, grossMarginPaise: net - 24_000, operatingResultPaise: net - 24_000 - 1_800_000 });

    const cash = await buildReport(handle.db, "cash", period, now);
    expect(cash.values).toMatchObject({ collectedCashPaise: 41_700, supplierPaymentsPaise: 50_000, otherExpensesPaise: 1_800_000 });
  });
});
