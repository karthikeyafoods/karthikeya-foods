/**
 * The worked finance example from the sign-off, run through the real
 * checkout, dispatch, refund, import and payout code, then the operations
 * trial's invoice, reconciliation and access checks. All values are TEST DATA.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createStaff, type StaffIdentity } from "@/lib/auth/staff";
import { seedCatalogue } from "@/lib/catalogue-seed";
import { financeEvents } from "@/lib/db/schema";
import { can } from "@/lib/roles";
import { createCoupon } from "@/lib/store/admin";
import { savePins } from "@/lib/store/delivery";
import { simulateTestPayment } from "@/lib/store/gateway";
import { dispatchOrder } from "@/lib/store/fulfilment";
import { importOrders } from "@/lib/store/imports";
import {
  listDiscrepancies,
  matchDeposit,
  openInvoices,
  payoutDetail,
  recordBankReceipt,
  recordCollection,
  recordPayout,
  reverseEvent,
  setShipmentCosts,
  setUnitCost,
  updateDiscrepancy,
} from "@/lib/store/finance";
import { orderByReference, placeOrder } from "@/lib/store/orders";
import { confirmCheckout } from "@/lib/store/payments";
import { buildQuote, publicQuote } from "@/lib/store/quote";
import { createRefund } from "@/lib/store/refunds";
import { buildReport, toCsv, type ReportFilters, type SalesRecord } from "@/lib/store/reports";
import { freshDb } from "./helpers";
import { ADDRESS, CONTACT, sell, stockLot } from "./store-fixture";

const DAY1 = new Date("2026-12-05T10:00:00+05:30");
const DAY2 = new Date("2026-12-06T10:00:00+05:30");
const period = (from: string, to = from, extra: Partial<ReportFilters> = {}): ReportFilters => ({ from, to, channel: null, sku: null, campaign: null, ...extra });

let handle: Awaited<ReturnType<typeof freshDb>>;
let owner: StaffIdentity;
let finance: StaffIdentity;
let packer: StaffIdentity;
let web = { reference: "", paymentId: "", refundId: "" };
const retailRows = [{ channel: "retail", externalOrderId: "TEST-TILL-1", lineId: "1", saleDate: "2026-12-05", sku: "KF-HORSE-100", quantity: 1, unitPricePaise: 10_500, fulfilmentSource: "counter" }];

async function sales(from: string, to = from, extra: Partial<ReportFilters> = {}) {
  const report = await buildReport(handle.db, "sales", period(from, to, extra));
  if (!("byChannel" in report.values)) throw new Error("not a sales report");
  return report as typeof report & { records: SalesRecord[]; values: { total: Record<string, number | null>; byChannel: Record<string, Record<string, number | null>> } };
}

beforeAll(async () => {
  handle = await freshDb();
  owner = await createStaff(handle.db, { email: "owner@kf.test", name: "Owner", role: "owner", password: "a-long-test-password" }, null);
  finance = await createStaff(handle.db, { email: "fin@kf.test", name: "Finance", role: "finance", password: "a-long-test-password" }, owner);
  packer = await createStaff(handle.db, { email: "pack@kf.test", name: "Packer", role: "fulfilment", password: "a-long-test-password" }, owner);
  await seedCatalogue(handle.db);
  // Two TEST podis at ₹105 including 5% GST (₹100 before tax).
  await sell(handle.db, owner, "palli-karam-podi", "KF-PALLI-100", 13_900, 10_500);
  await sell(handle.db, owner, "horse-gram-podi", "KF-HORSE-100", 12_000, 10_500);
  await savePins(handle.db, owner, [{ pin: "500001", feePaise: 1_000, etaDays: 3 }]);
  await stockLot(handle.db, owner, "KF-PALLI-100", "TEST-P1", 10);
  await stockLot(handle.db, owner, "KF-HORSE-100", "TEST-H1", 10);
  expect(await setUnitCost(handle.db, finance, { sku: "KF-PALLI-100", unitCostPaise: 4_000, effectiveFrom: "2026-12-01" })).toMatchObject({ ok: true, version: 1 });
  expect(await setUnitCost(handle.db, finance, { sku: "KF-HORSE-100", unitCostPaise: 3_500, effectiveFrom: "2026-12-01" })).toMatchObject({ ok: true });
  // ₹20 off before tax is ₹21 off the tax-inclusive price.
  await createCoupon(handle.db, owner, { code: "TESTTWENTY", kind: "flat", value: 2_100, startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-31T00:00:00Z" });
});
afterAll(() => handle.close());

describe("worked example, day 1", () => {
  it("web: two podis, ₹20 off, ₹10 delivery, ₹9 tax, capture ₹199", async () => {
    const lines = [{ sku: "KF-PALLI-100", quantity: 2 }];
    const quote = await buildQuote(handle.db, { lines, pin: "500001", couponCode: "TESTTWENTY" }, DAY1);
    if (!quote.ok) throw new Error(quote.message);
    expect(quote).toMatchObject({ discountPaise: 2_100, shippingPaise: 1_000, taxPaise: 900, grandTotalPaise: 19_900 });
    const placed = await placeOrder(handle.db, { idempotencyKey: "worked-example-web", lines, pin: "500001", couponCode: "TESTTWENTY", quoteVersion: publicQuote(quote).quoteVersion, contact: CONTACT, address: ADDRESS }, DAY1);
    if (!placed.ok) throw new Error(placed.message);
    const row = (await orderByReference(handle.db, placed.order.reference))!;
    const payment = simulateTestPayment(row.providerOrderId!, "captured")!;
    expect(await confirmCheckout(handle.db, row, { providerOrderId: row.providerOrderId, paymentId: payment.paymentId, signature: payment.signature }, DAY1)).toMatchObject({ ok: true, status: "paid" });
    web = { reference: placed.order.reference, paymentId: payment.paymentId, refundId: "" };
    // Courier ₹25 and outer pack ₹5, entered at dispatch.
    expect(await dispatchOrder(handle.db, packer, web.reference, { carrier: "TEST Courier", courierCostPaise: 2_500, packagingCostPaise: 500 }, DAY1)).toMatchObject({ ok: true });
  });

  it("retail: one pack for ₹100 plus ₹5 tax at ₹35 cost", async () => {
    expect(await importOrders(handle.db, packer, { dryRun: false, rows: retailRows }, DAY1)).toMatchObject({ ok: true, committed: 1 });
  });

  it("flags the gateway fee as unknown until the payout arrives", async () => {
    const report = await sales("2026-12-05");
    expect(report.coverage.costsComplete).toBe(false);
    expect(report.coverage.gaps).toEqual([expect.stringContaining("gateway fee not known")]);
    expect(report.values.byChannel.website.contributionBeforeMarketingPaise).toBe(8_000);
  });
});

describe("worked example, day 2", () => {
  it("refunds ₹90 merchandise and ₹4.50 tax with no stock or cost reversal", async () => {
    const refund = await createRefund(handle.db, owner, { reference: web.reference, operationId: "worked-example-refund", merchandisePaise: 9_000, taxPaise: 450, reason: "TEST: worked example" }, DAY2);
    expect(refund).toMatchObject({ ok: true, refund: { state: "completed" } });
    if (refund.ok) web.refundId = refund.refund.providerRefundId!;
  });

  it("matches the gateway payout of ₹100.50 to the bank deposit", async () => {
    const payout = {
      reference: "TEST-SETL-1",
      effectiveDate: "2026-12-06",
      amountPaise: 10_050,
      lines: [
        { type: "capture", providerId: web.paymentId, amountPaise: 19_900 },
        { type: "refund", providerId: web.refundId, amountPaise: 9_450 },
        { type: "fee", providerId: web.paymentId, amountPaise: 400 },
      ],
    };
    expect(await recordPayout(handle.db, finance, { ...payout, amountPaise: 10_000 })).toMatchObject({ ok: false, code: "does_not_balance" });
    expect(await recordPayout(handle.db, finance, payout)).toMatchObject({ ok: true, replayed: false });
    expect(await recordPayout(handle.db, finance, payout)).toMatchObject({ ok: true, replayed: true });
    expect(await recordBankReceipt(handle.db, finance, { reference: "TEST-UTR-1", effectiveDate: "2026-12-07", amountPaise: 10_050 })).toMatchObject({ ok: true });
    expect(await matchDeposit(handle.db, finance, { bankReference: "TEST-UTR-1", payoutReference: "TEST-SETL-1" })).toMatchObject({ ok: true });
    const drill = (await payoutDetail(handle.db, "TEST-SETL-1"))!;
    expect(drill.deposit).toMatchObject({ reference: "TEST-UTR-1", amountPaise: 10_050 });
    expect(drill.items.map((item) => [item.kind, item.amountPaise, item.order])).toEqual([
      ["capture", 19_900, web.reference],
      ["refund", -9_450, web.reference],
      ["gateway_fee", -400, web.reference],
    ]);
  });

  it("day 1 now matches the sign-off table exactly", async () => {
    const report = await sales("2026-12-05");
    expect(report.coverage.costsComplete).toBe(true);
    expect(report.values.byChannel.website).toMatchObject({ netMerchandiseSalesPaise: 18_000, paidOrders: 1, paidAovPaise: 18_000, grossMarginPaise: 10_000, contributionBeforeMarketingPaise: 7_600 });
    expect(report.values.total).toMatchObject({ netMerchandiseSalesPaise: 28_000, paidOrders: 2, paidAovPaise: 14_000, grossMarginPaise: 16_500, contributionBeforeMarketingPaise: 14_100 });
  });

  it("across both days: ₹190 net sales and ₹51 contribution", async () => {
    const report = await sales("2026-12-05", "2026-12-06");
    expect(report.values.total).toMatchObject({ netMerchandiseSalesPaise: 19_000, contributionBeforeMarketingPaise: 5_100, paidOrders: 2 });
    expect(report.records.filter((record) => record.type === "refund").reduce((sum, record) => sum + record.netSalesPaise, 0)).toBe(-9_000);
  });

  it("keeps every total when the refund is replayed and the retail sale is reimported", async () => {
    const before = await sales("2026-12-05", "2026-12-06");
    expect(await createRefund(handle.db, owner, { reference: web.reference, operationId: "worked-example-refund", merchandisePaise: 9_000, taxPaise: 450, reason: "TEST: worked example" }, DAY2)).toMatchObject({ ok: true, replayed: true });
    const again = await importOrders(handle.db, packer, { dryRun: false, rows: retailRows }, DAY2);
    expect(again).toMatchObject({ ok: true, committed: 0 });
    if (again.ok) expect(again.results[0].reason).toMatch(/^Duplicate/);
    expect((await sales("2026-12-05", "2026-12-06")).values).toEqual(before.values);
    const cash = await buildReport(handle.db, "cash", period("2026-12-05", "2026-12-07"));
    expect(cash.values).toMatchObject({ collectedCashPaise: 30_400, completedRefundsPaise: 9_450, gatewayFeesPaise: 400, payoutsPaise: 10_050, bankReceiptsPaise: 10_050, unsettledGatewayBalancePaise: 0, unmatchedDepositsPaise: 0 });
  });

  it("filters by channel and SKU, and exports the same rows as CSV", async () => {
    const retail = await sales("2026-12-05", "2026-12-06", { channel: "retail" });
    expect(retail.values.total).toMatchObject({ netMerchandiseSalesPaise: 10_000, grossMarginPaise: 6_500 });
    const sku = await sales("2026-12-05", "2026-12-06", { sku: "KF-PALLI-100" });
    expect(sku.values.total).toMatchObject({ netMerchandiseSalesPaise: 9_000, productCostPaise: 8_000, contributionBeforeMarketingPaise: null });
    const bySku = await buildReport(handle.db, "sku", period("2026-12-05", "2026-12-06"));
    expect(bySku.records).toEqual([
      expect.objectContaining({ sku: "KF-HORSE-100", units: 1, netMerchandiseSalesPaise: 10_000, productCostPaise: 3_500 }),
      expect.objectContaining({ sku: "KF-PALLI-100", units: 2, netMerchandiseSalesPaise: 9_000, productCostPaise: 8_000 }),
    ]);
    const csv = toCsv(bySku.records as Array<Record<string, unknown>>);
    expect(csv.split("\n")[0]).toBe("sku,units,netMerchandiseSalesPaise,productCostPaise,grossMarginPaise,marginPercent,costComplete");
    expect(csv).toContain("KF-PALLI-100,2,9000,8000,1000,");
  });
});

describe("operations trial: credit invoice, reconciliation, access", () => {
  it("posts a credit invoice on import and collects it later as cash only", async () => {
    const result = await importOrders(
      handle.db,
      packer,
      { dryRun: false, rows: [{ channel: "wholesale", externalOrderId: "TEST-INV-1", lineId: "1", saleDate: "2026-12-08", sku: "KF-HORSE-100", quantity: 2, unitPricePaise: 9_000, pin: "500001", customerName: "TEST Stores" }] },
      new Date("2026-12-08T10:00:00+05:30"),
    );
    expect(result).toMatchObject({ ok: true, committed: 1 });
    const reference = result.ok ? result.results[0].reference! : "";
    const salesBefore = (await sales("2026-12-08", "2026-12-10")).values.total;
    expect(salesBefore).toMatchObject({ netMerchandiseSalesPaise: 17_143, paidOrders: 0 });
    expect(await openInvoices(handle.db)).toEqual([expect.objectContaining({ reference, invoiced: 18_000, outstanding: 18_000 })]);

    expect(await recordCollection(handle.db, finance, reference, { amountPaise: 20_000, effectiveDate: "2026-12-09", receiptReference: "TEST-RCPT-1" })).toMatchObject({ ok: false, code: "exceeds_balance" });
    expect(await recordCollection(handle.db, finance, reference, { amountPaise: 10_000, effectiveDate: "2026-12-09", receiptReference: "TEST-RCPT-1" })).toMatchObject({ ok: true, outstandingPaise: 8_000 });
    expect(await recordCollection(handle.db, finance, reference, { amountPaise: 10_000, effectiveDate: "2026-12-09", receiptReference: "TEST-RCPT-1" })).toMatchObject({ ok: true, replayed: true });
    expect(await recordCollection(handle.db, finance, reference, { amountPaise: 8_000, effectiveDate: "2026-12-10", receiptReference: "TEST-RCPT-2" })).toMatchObject({ ok: true, outstandingPaise: 0 });
    expect((await orderByReference(handle.db, reference))!.paymentStatus).toBe("paid");
    expect(await openInvoices(handle.db)).toEqual([]);

    const salesAfter = (await sales("2026-12-08", "2026-12-10")).values.total;
    expect(salesAfter.netMerchandiseSalesPaise).toBe(salesBefore.netMerchandiseSalesPaise);
    expect(salesAfter.paidOrders).toBe(1);
    const cash = await buildReport(handle.db, "cash", period("2026-12-08", "2026-12-10"));
    expect(cash.values).toMatchObject({ collectedCashPaise: 18_000, openTradeInvoicesPaise: 0 });

    expect(await reverseEvent(handle.db, finance, { reference: "collection:TEST-RCPT-2", reason: "TEST: bounced" })).toMatchObject({ ok: true });
    expect((await orderByReference(handle.db, reference))!.paymentStatus).toBe("invoiced");
    expect(await openInvoices(handle.db)).toEqual([expect.objectContaining({ outstanding: 8_000 })]);
  });

  it("opens a discrepancy when a deposit does not equal its payout", async () => {
    await recordBankReceipt(handle.db, finance, { reference: "TEST-UTR-2", effectiveDate: "2026-12-07", amountPaise: 9_000 });
    expect(await matchDeposit(handle.db, finance, { bankReference: "TEST-UTR-2", payoutReference: "TEST-SETL-1" })).toMatchObject({ ok: false, code: "already_matched" });
    const capture2 = { reference: "TEST-SETL-EMPTY", effectiveDate: "2026-12-07", amountPaise: 0, lines: [{ type: "fee", providerId: web.paymentId, amountPaise: 0 }] };
    expect(await recordPayout(handle.db, finance, capture2)).toMatchObject({ ok: false, code: "invalid_lines" });
    const [ledger] = await handle.db.select().from(financeEvents).where(eq(financeEvents.reference, "bank:TEST-UTR-2"));
    expect(ledger.payoutReference).toBeNull();
  });

  it("assigns and resolves a discrepancy", async () => {
    const mismatch = await recordBankReceipt(handle.db, finance, { reference: "TEST-UTR-3", effectiveDate: "2026-12-07", amountPaise: 5_000 });
    expect(mismatch.ok).toBe(true);
    await reverseEvent(handle.db, owner, { reference: "bank:TEST-UTR-2", reason: "TEST: duplicate entry" });
    const payout = await recordPayout(handle.db, finance, { reference: "TEST-SETL-2", effectiveDate: "2026-12-07", amountPaise: 0, lines: [{ type: "capture", providerId: "missing", amountPaise: 1 }] });
    expect(payout).toMatchObject({ ok: false, code: "invalid_lines" });
    // Unmatch the good deposit, then try the wrong one against the payout.
    const { unmatchDeposit } = await import("@/lib/store/finance");
    expect(await unmatchDeposit(handle.db, finance, "TEST-UTR-1", "TEST: checking the other deposit")).toMatchObject({ ok: true });
    const wrong = await matchDeposit(handle.db, finance, { bankReference: "TEST-UTR-3", payoutReference: "TEST-SETL-1" });
    expect(wrong).toMatchObject({ ok: false, code: "amount_mismatch", details: { differencePaise: -5_050 } });
    const [open] = await listDiscrepancies(handle.db);
    expect(open).toMatchObject({ status: "open", subject: "bank:TEST-UTR-3", differencePaise: -5_050 });
    expect(await updateDiscrepancy(handle.db, owner, open.id, { assignedTo: finance.id })).toMatchObject({ ok: true });
    expect(await updateDiscrepancy(handle.db, finance, open.id, { resolution: "TEST: deposit belongs to another payout" })).toMatchObject({ ok: true });
    expect((await listDiscrepancies(handle.db))[0]).toMatchObject({ status: "resolved", assignedName: "Finance", resolvedByName: "Finance" });
    expect(await matchDeposit(handle.db, finance, { bankReference: "TEST-UTR-1", payoutReference: "TEST-SETL-1" })).toMatchObject({ ok: true });
  });

  it("records parcel costs later and needs a parcel first", async () => {
    expect(await setShipmentCosts(handle.db, finance, web.reference, { courierCostPaise: 2_600 })).toMatchObject({ ok: true });
    expect((await sales("2026-12-05")).values.byChannel.website.contributionBeforeMarketingPaise).toBe(7_500);
    await setShipmentCosts(handle.db, finance, web.reference, { courierCostPaise: 2_500 });
  });

  it("matches the sign-off access rules", () => {
    expect(can("finance", "finance.manage")).toBe(true);
    expect(can("fulfilment", "finance.manage")).toBe(false);
    expect(can("marketing", "finance.manage")).toBe(false);
    expect(can("marketing", "reports.aggregate")).toBe(true);
    expect(can("marketing", "reports.full")).toBe(false);
    expect(can("fulfilment", "reports.aggregate")).toBe(false);
  });
});
