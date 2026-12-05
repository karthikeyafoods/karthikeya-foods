/**
 * The staff side of the operations trial: lots, packing from the right lots,
 * dispatch, returns, payment review, channel imports (incl. a duplicate),
 * offers that need approval, and team access. All values are TEST DATA.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { authorise, changePassword, createStaff, signIn, startMfaEnrolment, updateStaff, verifyMfa, type StaffIdentity } from "@/lib/auth/staff";
import { base32Decode, hotp, totpStep } from "@/lib/auth/crypto";
import { orderLineLots, orders, reservations, shipments, staffUsers, stockMovements } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { can } from "@/lib/roles";
import { createCoupon, updateCoupon } from "@/lib/store/admin";
import { cancelUnpaidOrder, dispatchOrder, packingPlan, recordReturn, resolveReview, startPacking } from "@/lib/store/fulfilment";
import { csvToRows, importOrders, IMPORT_TEMPLATE } from "@/lib/store/imports";
import { changeLotStock, lotDetail, setLotState } from "@/lib/store/inventory";
import { orderByReference, placeOrder } from "@/lib/store/orders";
import { applyCapture, expireHolds } from "@/lib/store/payments";
import { buildQuote, publicQuote } from "@/lib/store/quote";
import { searchOrders, staffOrderDetail } from "@/lib/store/staff-orders";
import { freshDb, SIGNOFF_DAY } from "./helpers";
import { ADDRESS, CONTACT, paidOrder, readyStore, stockLot, TEST_PIN } from "./store-fixture";

let handle: Awaited<ReturnType<typeof freshDb>>;
let owner: StaffIdentity;
let packer: StaffIdentity;
let marketing: StaffIdentity;
const now = new Date(SIGNOFF_DAY);
const later = (minutes: number) => new Date(SIGNOFF_DAY + minutes * 60_000);

beforeAll(async () => {
  handle = await freshDb();
  ({ owner } = (await readyStore(handle.db)) as { owner: StaffIdentity });
  packer = await createStaff(handle.db, { email: "pack@kf.test", name: "Packer", role: "fulfilment", password: "a-long-test-password" }, owner);
  marketing = await createStaff(handle.db, { email: "mkt@kf.test", name: "Marketing", role: "marketing", password: "a-long-test-password" }, owner);
});
afterAll(() => handle.close());

const onHand = async (lotCode: string) => (await lotDetail(handle.db, lotCode))!.lot.onHand;

describe("lots", () => {
  it("needs a reason to write off or adjust, and never removes packs held for orders", async () => {
    expect(await changeLotStock(handle.db, packer, "PK-LATE", { kind: "write_off", quantity: 1, reason: "" })).toMatchObject({ ok: false, code: "reason_required" });
    expect(await changeLotStock(handle.db, packer, "PK-LATE", { kind: "write_off", quantity: 1, reason: "TEST: cracked jar" })).toMatchObject({ ok: true, onHand: 9 });
    expect(await changeLotStock(handle.db, packer, "PK-LATE", { kind: "adjust", quantity: 1, reason: "TEST: recount found one" })).toMatchObject({ ok: true, onHand: 10 });
    const reference = await paidOrder(handle.db, [{ sku: "KF-HORSE-100", quantity: 1 }], now);
    expect(await changeLotStock(handle.db, packer, "HG-ONE", { kind: "write_off", quantity: 1, reason: "TEST" })).toMatchObject({ ok: false, code: "held_for_orders" });
    const ledger = await lotDetail(handle.db, "PK-LATE");
    expect(ledger!.movements.map((row) => [row.kind, row.quantity])).toEqual([["receive", 10], ["write_off", -1], ["adjust", 1]]);
    await cancelOrderForTest(reference);
  });
});

async function cancelOrderForTest(reference: string) {
  // Paid orders are refunded, not cancelled; for the test, free the hold directly.
  const row = (await orderByReference(handle.db, reference))!;
  await handle.db.update(reservations).set({ status: "released" }).where(eq(reservations.orderId, row.id));
  await handle.db.update(orders).set({ fulfilmentStatus: "cancelled" }).where(eq(orders.id, row.id));
}

describe("packing and dispatch", () => {
  let reference: string;

  it("packs from the lots held at checkout, earliest best-before first", async () => {
    reference = await paidOrder(handle.db, [{ sku: "KF-PALLI-100", quantity: 3 }], now);
    const plan = await packingPlan(handle.db, (await orderByReference(handle.db, reference))!, now);
    expect(plan.short).toEqual([]);
    expect(plan.picks.map((pick) => [pick.lotCode, pick.quantity, pick.fromHold])).toEqual([
      ["PK-EARLY", 2, true],
      ["PK-LATE", 1, true],
    ]);
  });

  it("never picks a lot that was put on hold after the order; it picks another eligible lot", async () => {
    await setLotState(handle.db, owner, "PK-EARLY", "held", "TEST: label check");
    const plan = await packingPlan(handle.db, (await orderByReference(handle.db, reference))!, now);
    expect(plan.picks.some((pick) => pick.lotCode === "PK-EARLY")).toBe(false);
    expect(plan.picks.reduce((sum, pick) => sum + pick.quantity, 0)).toBe(3);
  });

  it("refuses to dispatch without a carrier or tracking number, or an unpaid order", async () => {
    expect(await dispatchOrder(handle.db, packer, reference, {}, now)).toMatchObject({ ok: false, code: "invalid_fields" });
    const quote = await buildQuote(handle.db, { lines: [{ sku: "KF-PALLI-100", quantity: 1 }], pin: TEST_PIN }, now);
    if (!quote.ok) throw new Error(quote.message);
    const unpaid = await placeOrder(handle.db, { idempotencyKey: "unpaid-order-1", lines: [{ sku: "KF-PALLI-100", quantity: 1 }], pin: TEST_PIN, quoteVersion: publicQuote(quote).quoteVersion, contact: CONTACT, address: ADDRESS }, now);
    if (!unpaid.ok) throw new Error(unpaid.message);
    expect(await dispatchOrder(handle.db, packer, unpaid.order.reference, { carrier: "TEST Courier" }, now)).toMatchObject({ ok: false, code: "not_paid" });
    expect(await cancelUnpaidOrder(handle.db, owner, unpaid.order.reference, { reason: "TEST: customer asked" })).toMatchObject({ ok: true });
    expect((await orderByReference(handle.db, unpaid.order.reference))!.fulfilmentStatus).toBe("cancelled");
  });

  it("records the actual lots, quantities, tracking, time and packer", async () => {
    const before = await onHand("PK-LATE");
    expect(await startPacking(handle.db, packer, reference)).toMatchObject({ ok: true });
    const result = await dispatchOrder(handle.db, packer, reference, { carrier: "TEST Courier", trackingNumber: "TEST123", trackingUrl: "https://courier.example.test/TEST123" }, later(30));
    expect(result).toMatchObject({ ok: true });
    const row = (await orderByReference(handle.db, reference))!;
    expect(row.fulfilmentStatus).toBe("dispatched");
    expect(await onHand("PK-LATE")).toBe(before - 3);
    const links = await handle.db.select().from(orderLineLots);
    expect(links.reduce((sum, link) => sum + link.quantity, 0)).toBe(3);
    const [shipment] = await handle.db.select().from(shipments).where(eq(shipments.orderId, row.id));
    expect(shipment).toMatchObject({ carrier: "TEST Courier", trackingNumber: "TEST123", dispatchedBy: packer.id });
    expect(await handle.db.select().from(reservations).where(and(eq(reservations.orderId, row.id), eq(reservations.status, "live")))).toHaveLength(0);
    expect(await dispatchOrder(handle.db, packer, reference, { carrier: "TEST Courier" }, later(31))).toMatchObject({ ok: false, code: "wrong_state" });
    await setLotState(handle.db, owner, "PK-EARLY", "released", null, now);
  });

  it("shows the whole story on the order timeline", async () => {
    const detail = (await staffOrderDetail(handle.db, reference))!;
    const kinds = detail.events.map((event) => event.kind);
    for (const kind of ["order", "stock", "finance", "shipment", "staff"]) expect(kinds).toContain(kind);
    expect(detail.lines[0].lots.map((lot) => lot.lotCode)).toEqual(["PK-LATE"]);
    expect((await searchOrders(handle.db, { q: "buyer@example" })).some((row) => row.reference === reference)).toBe(true);
    expect((await searchOrders(handle.db, { sku: "KF-PALLI-100", queue: "dispatched" })).map((row) => row.reference)).toContain(reference);
  });

  it("puts reviewed returns back in stock only when staff choose to", async () => {
    const before = await onHand("PK-LATE");
    expect(await recordReturn(handle.db, packer, reference, { items: [{ lotCode: "PK-LATE", quantity: 1, decision: "restock" }] })).toMatchObject({ ok: false, code: "reason_required" });
    expect(await recordReturn(handle.db, packer, reference, { items: [{ lotCode: "PK-LATE", quantity: 4, decision: "restock" }], note: "TEST" })).toMatchObject({ ok: false, code: "too_many" });
    const result = await recordReturn(handle.db, packer, reference, {
      items: [
        { lotCode: "PK-LATE", quantity: 1, decision: "restock" },
        { lotCode: "PK-LATE", quantity: 1, decision: "discard" },
      ],
      note: "TEST: one sealed and fine, one seal broken",
    });
    expect(result).toMatchObject({ ok: true });
    expect(await onHand("PK-LATE")).toBe(before + 1);
  });
});

describe("late payment review", () => {
  it("lets the owner keep an order once stock is back", async () => {
    // Order the last horse gram pack, let the hold lapse, sell the pack elsewhere, then pay late.
    const lines = [{ sku: "KF-HORSE-100", quantity: 1 }];
    const quote = await buildQuote(handle.db, { lines, pin: TEST_PIN }, later(100));
    if (!quote.ok) throw new Error(quote.message);
    const late = await placeOrder(handle.db, { idempotencyKey: "late-review-1", lines, pin: TEST_PIN, quoteVersion: publicQuote(quote).quoteVersion, contact: CONTACT, address: ADDRESS }, later(100));
    if (!late.ok) throw new Error(late.message);
    await expireHolds(handle.db, later(130));
    await paidOrder(handle.db, lines, later(131), "other@example.test");
    const row = (await orderByReference(handle.db, late.order.reference))!;
    await handle.db.transaction((tx) => applyCapture(tx, row.providerOrderId!, { id: "pay_late_test", amountPaise: row.grandTotalPaise, currency: "INR" }, later(132)));
    expect((await orderByReference(handle.db, row.reference))!.paymentStatus).toBe("late_capture_review");

    expect(await resolveReview(handle.db, owner, row.reference, { note: "TEST" }, later(133))).toMatchObject({ ok: false, code: "not_enough_stock" });
    await stockLot(handle.db, owner, "KF-HORSE-100", "HG-TWO", 3);
    expect(await resolveReview(handle.db, owner, row.reference, { note: "TEST: new batch released" }, later(134))).toMatchObject({ ok: true });
    expect((await orderByReference(handle.db, row.reference))!.paymentStatus).toBe("paid");
  });
});

describe("channel imports", () => {
  const rows = [
    { channel: "retail", externalOrderId: "TEST-SHOP-1", lineId: "1", saleDate: "2026-12-05", sku: "KF-PALLI-100", quantity: 2, unitPricePaise: 13_900, fulfilmentSource: "counter" },
    { channel: "wholesale", externalOrderId: "TEST-WS-1", lineId: "1", saleDate: "2026-12-04", sku: "KF-PALLI-100", quantity: 2, unitPricePaise: 11_000, pin: TEST_PIN, customerName: "TEST Stores" },
    { channel: "phone", externalOrderId: "TEST-PH-1", lineId: "1", saleDate: "2026-12-05", sku: "KF-NOPE-100", quantity: 1, unitPricePaise: 100, pin: TEST_PIN },
    { channel: "phone", externalOrderId: "TEST-PH-1", lineId: "2", saleDate: "2026-12-05", sku: "KF-PALLI-100", quantity: 1, unitPricePaise: 12_900, pin: TEST_PIN },
    { channel: "retail", externalOrderId: "TEST-SHOP-2", lineId: "1", saleDate: "2026-12-05", sku: "KF-PALLI-100", quantity: 1, unitPricePaise: 99_999, fulfilmentSource: "none" },
  ];

  it("previews without writing, with a reason for every rejected row", async () => {
    const count = async () => (await handle.db.select().from(orders)).length;
    const before = await count();
    const preview = await importOrders(handle.db, packer, { dryRun: true, rows }, now);
    expect(preview).toMatchObject({ ok: true, committed: 0, orders: 2 });
    if (!preview.ok) return;
    expect(preview.results.filter((row) => !row.ok).map((row) => [row.row, row.reason])).toEqual([
      [3, expect.stringContaining("unknown SKU KF-NOPE-100")],
      [4, expect.stringContaining("unknown SKU KF-NOPE-100")],
      [5, expect.stringContaining("above the pack MRP")],
    ]);
    expect(await count()).toBe(before);
  });

  it("commits each good order, takes counter stock now, and rejects a re-import as a duplicate", async () => {
    const before = (await lotDetail(handle.db, "PK-EARLY"))!.lot.onHand + (await onHand("PK-LATE"));
    const result = await importOrders(handle.db, packer, { dryRun: false, rows }, now);
    expect(result).toMatchObject({ ok: true, committed: 2 });
    const retail = (await searchOrders(handle.db, { q: "TEST-SHOP-1" }))[0];
    expect(retail).toMatchObject({ channel: "retail", paymentStatus: "paid", fulfilmentStatus: "delivered", grandTotalPaise: 27_800 });
    const wholesale = (await searchOrders(handle.db, { q: "TEST-WS-1" }))[0];
    expect(wholesale).toMatchObject({ paymentStatus: "invoiced", fulfilmentStatus: "unfulfilled" });
    const after = (await lotDetail(handle.db, "PK-EARLY"))!.lot.onHand + (await onHand("PK-LATE"));
    expect(after).toBe(before - 2); // counter sale left stock; wholesale is only held until packed

    const again = await importOrders(handle.db, packer, { dryRun: false, rows: rows.slice(0, 2) }, now);
    expect(again).toMatchObject({ ok: true, committed: 0 });
    if (again.ok) expect(again.results.every((row) => !row.ok && row.reason?.startsWith("Duplicate"))).toBe(true);
    expect((await searchOrders(handle.db, { q: "TEST-SHOP-1" })).length).toBe(1);
  });

  it("reads the CSV template", async () => {
    const parsed = csvToRows(IMPORT_TEMPLATE);
    expect(Array.isArray(parsed) && parsed[0]).toMatchObject({ channel: "retail", sku: "KF-PALLI-100", fulfilmentSource: "counter" });
    expect(csvToRows('channel,externalOrderId,saleDate,sku,quantity,unitPricePaise\nretail,"A,1",2026-12-05,X,1,"1"')).toEqual([
      { channel: "retail", externalOrderId: "A,1", saleDate: "2026-12-05", sku: "X", quantity: "1", unitPricePaise: "1" },
    ]);
  });
});

describe("offers", () => {
  const offer = { kind: "flat", value: 5_000, startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-31T00:00:00Z" };

  it("does nothing at checkout until the owner approves a marketing draft", async () => {
    expect(await createCoupon(handle.db, marketing, { ...offer, code: "TESTDRAFT" })).toMatchObject({ ok: true });
    const draft = await buildQuote(handle.db, { lines: [{ sku: "KF-PALLI-100", quantity: 1 }], pin: TEST_PIN, couponCode: "TESTDRAFT" }, now);
    expect(draft).toMatchObject({ ok: true, discountPaise: 0, coupon: { applied: false } });
    expect(await updateCoupon(handle.db, marketing, "TESTDRAFT", { approve: true })).toMatchObject({ ok: false, code: "owner_required" });
    expect(await updateCoupon(handle.db, owner, "TESTDRAFT", { approve: true })).toMatchObject({ ok: true });
    expect(await buildQuote(handle.db, { lines: [{ sku: "KF-PALLI-100", quantity: 1 }], pin: TEST_PIN, couponCode: "TESTDRAFT" }, now)).toMatchObject({ discountPaise: 5_000 });
  });

  it("stops once its budget is used", async () => {
    await createCoupon(handle.db, owner, { ...offer, code: "TESTBUDGET", budgetPaise: 6_000 });
    await paidOrderWithCoupon("TESTBUDGET");
    const second = await buildQuote(handle.db, { lines: [{ sku: "KF-PALLI-100", quantity: 1 }], pin: TEST_PIN, couponCode: "TESTBUDGET" }, now);
    expect(second).toMatchObject({ discountPaise: 0, coupon: { applied: false, message: "This offer has ended." } });
  });

  async function paidOrderWithCoupon(code: string) {
    const lines = [{ sku: "KF-PALLI-100", quantity: 1 }];
    const quote = await buildQuote(handle.db, { lines, pin: TEST_PIN, couponCode: code }, now);
    if (!quote.ok) throw new Error(quote.message);
    const placed = await placeOrder(handle.db, { idempotencyKey: `coupon-${code}`, lines, pin: TEST_PIN, couponCode: code, quoteVersion: publicQuote(quote).quoteVersion, contact: CONTACT, address: ADDRESS }, now);
    if (!placed.ok) throw new Error(placed.message);
  }
});

describe("team access", () => {
  it("makes a new member choose their own password before doing anything", async () => {
    const temp = "temporary-pass-123";
    const member = await createStaff(handle.db, { email: "new@kf.test", name: "New", role: "finance", password: temp, temporary: true }, owner);
    const signedIn = await signIn(handle.db, { email: member.email, password: temp }, now);
    if (!signedIn.ok) throw new Error(signedIn.message);
    const enrol = await startMfaEnrolment(handle.db, signedIn.token, env().authSecret, now);
    if (!enrol.ok) throw new Error("enrol failed");
    const code = hotp(base32Decode(enrol.secret), totpStep(now.getTime()));
    expect(await verifyMfa(handle.db, signedIn.token, code, env().authSecret, now)).toMatchObject({ ok: true });
    expect(await authorise(handle.db, signedIn.token, ["finance"], now)).toMatchObject({ ok: false, code: "password_change_required" });
    expect(await changePassword(handle.db, signedIn.token, { currentPassword: temp, newPassword: "short" }, now)).toMatchObject({ ok: false });
    expect(await changePassword(handle.db, signedIn.token, { currentPassword: temp, newPassword: "a-brand-new-long-password" }, now)).toMatchObject({ ok: true });
    expect(await authorise(handle.db, signedIn.token, ["finance"], now)).toMatchObject({ ok: true });
  });

  it("keeps at least one owner and lets the owner reset someone's access", async () => {
    expect(await updateStaff(handle.db, owner, owner.id, { disabled: true })).toMatchObject({ ok: false });
    const reset = await updateStaff(handle.db, owner, packer.id, { resetAccess: true });
    expect(reset).toMatchObject({ ok: true, temporaryPassword: expect.any(String) });
    const [row] = await handle.db.select().from(staffUsers).where(eq(staffUsers.id, packer.id));
    expect(row).toMatchObject({ passwordResetRequired: true, totpSecretEnc: null });
  });

  it("matches the sign-off roles", () => {
    expect(can("fulfilment", "fulfilment.dispatch")).toBe(true);
    expect(can("fulfilment", "refunds.approve")).toBe(false);
    expect(can("marketing", "orders.view")).toBe(false);
    expect(can("marketing", "offers.manage")).toBe(true);
    expect(can("finance", "staff.manage")).toBe(false);
  });
});

void stockMovements;
