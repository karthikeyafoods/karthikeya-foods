/**
 * Phase 1 regression tests: order, payment, refund and job safety.
 * Each test reproduces an issue confirmed in review and checks the fix.
 * All prices, codes, lots and contacts are TEST DATA.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Actor } from "@/lib/catalogue-store";
import { coupons, jobs, notifications, orders, reservations } from "@/lib/db/schema";
import { health } from "@/lib/ops";
import { createCoupon } from "@/lib/store/admin";
import { requestTrackingCode } from "@/lib/store/customers";
import { cancelUnpaidOrder, dispatchOrder, resolveReview, startPacking } from "@/lib/store/fulfilment";
import { failNextTestOrder, GatewayError, setGateway, simulateTestPayment, TestGateway, type PaymentGateway } from "@/lib/store/gateway";
import { queueMessage, runDueJobs, setNotifier, type Message } from "@/lib/store/jobs";
import { orderByReference, placeOrder } from "@/lib/store/orders";
import { expireHolds, preparePayment, syncPayment } from "@/lib/store/payments";
import { buildQuote, publicQuote } from "@/lib/store/quote";
import { createRefund, REFUND_CLAIM_MS } from "@/lib/store/refunds";
import { freshDb, SIGNOFF_DAY } from "./helpers";
import { ADDRESS, CONTACT, paidOrder, readyStore, stockLot, TEST_PIN } from "./store-fixture";

let handle: Awaited<ReturnType<typeof freshDb>>;
let owner: Actor;
const sent: Message[] = [];
const now = new Date(SIGNOFF_DAY);
const later = (minutes: number) => new Date(SIGNOFF_DAY + minutes * 60_000);
const ONE = [{ sku: "KF-PALLI-100", quantity: 1 }];
let keyCounter = 0;

beforeAll(async () => {
  handle = await freshDb();
  ({ owner } = await readyStore(handle.db));
  await stockLot(handle.db, owner, "KF-PALLI-100", "PK-SAFETY", 40, "2027-06-30");
  setNotifier({ name: "test", send: async (message) => void sent.push(message) });
});
afterEach(() => setGateway(undefined));
afterAll(async () => {
  setNotifier(null);
  await handle.close();
});

/** An unpaid website order (payment not yet made). */
async function unpaidOrder(options: { couponCode?: string; at?: Date; email?: string } = {}) {
  const at = options.at ?? now;
  const quote = await buildQuote(handle.db, { lines: ONE, pin: TEST_PIN, couponCode: options.couponCode }, at);
  if (!quote.ok) throw new Error(quote.message);
  const placed = await placeOrder(
    handle.db,
    { idempotencyKey: `safety-${++keyCounter}-order`, lines: ONE, pin: TEST_PIN, couponCode: options.couponCode, quoteVersion: publicQuote(quote).quoteVersion, contact: { ...CONTACT, email: options.email ?? CONTACT.email }, address: ADDRESS },
    at,
  );
  if (!placed.ok) throw new Error(placed.message);
  return (await orderByReference(handle.db, placed.order.reference))!;
}

const liveHolds = async (orderId: string) =>
  handle.db.select().from(reservations).where(and(eq(reservations.orderId, orderId), eq(reservations.status, "live")));

async function fullRefund(reference: string, operationId: string) {
  const row = (await orderByReference(handle.db, reference))!;
  return createRefund(
    handle.db,
    owner,
    { reference, operationId, merchandisePaise: row.merchandiseGrossPaise - row.discountPaise - row.taxPaise, taxPaise: row.taxPaise, shippingPaise: row.shippingPaise, reason: "TEST full refund" },
    now,
  );
}

describe("1 and 7: refunded, unpaid and cancelled orders are never sent", () => {
  it("cancels a fully refunded unsent order, frees its stock, and refuses to pack or dispatch it", async () => {
    const reference = await paidOrder(handle.db, ONE, now);
    const row = (await orderByReference(handle.db, reference))!;
    expect(await liveHolds(row.id)).toHaveLength(1);

    expect(await fullRefund(reference, "TEST-full-refund-1")).toMatchObject({ ok: true });
    const after = (await orderByReference(handle.db, reference))!;
    expect(after).toMatchObject({ refundStatus: "full", fulfilmentStatus: "cancelled" });
    expect(await liveHolds(row.id)).toHaveLength(0);

    expect(await startPacking(handle.db, owner, reference)).toMatchObject({ ok: false, code: "refunded" });
    expect(await dispatchOrder(handle.db, owner, reference, { carrier: "TEST Couriers" }, now)).toMatchObject({ ok: false, code: "refunded" });
  });

  it("refuses to dispatch a fully refunded order that was already being packed", async () => {
    const reference = await paidOrder(handle.db, ONE, now);
    expect(await startPacking(handle.db, owner, reference)).toMatchObject({ ok: true });
    expect(await fullRefund(reference, "TEST-full-refund-2")).toMatchObject({ ok: true });
    expect(await dispatchOrder(handle.db, owner, reference, { carrier: "TEST Couriers" }, now)).toMatchObject({ ok: false, code: "refunded" });
  });

  it("refuses to pack an unpaid order", async () => {
    const row = await unpaidOrder();
    expect(await startPacking(handle.db, owner, row.reference)).toMatchObject({ ok: false, code: "not_paid" });
  });
});

describe("2: a payment that arrives after cancellation", () => {
  it("is recorded for review and refund; the order stays cancelled, holds no stock and sends no confirmation", async () => {
    const row = await unpaidOrder();
    expect(await cancelUnpaidOrder(handle.db, owner, row.reference, { reason: "TEST customer asked" })).toMatchObject({ ok: true });
    expect(await liveHolds(row.id)).toHaveLength(0);

    simulateTestPayment(row.providerOrderId!, "captured");
    await syncPayment(handle.db, (await orderByReference(handle.db, row.reference))!, later(5));

    const after = (await orderByReference(handle.db, row.reference))!;
    expect(after).toMatchObject({ paymentStatus: "late_capture_review", fulfilmentStatus: "cancelled" });
    expect(after.reviewReason).toMatch(/cancelled/);
    expect(await liveHolds(row.id)).toHaveLength(0);
    const queued = await handle.db.select().from(jobs).where(eq(jobs.dedupeKey, `order-confirmed:${row.id}`));
    expect(queued).toHaveLength(0);
    const alerts = await handle.db.select().from(jobs);
    expect(alerts.some((job) => (job.payload as Message).template === "owner_alert" && (job.payload as Message).orderId === row.id)).toBe(true);

    // It cannot be "kept"; it can be refunded.
    expect(await resolveReview(handle.db, owner, row.reference, { note: "TEST keep it" }, later(6))).toMatchObject({ ok: false, code: "cancelled" });
    expect(await fullRefund(row.reference, "TEST-cancelled-refund")).toMatchObject({ ok: true, refund: { state: "completed" } });
  });
});

describe("3: a refund is sent to the provider once", () => {
  /** The test gateway, counting refund calls and optionally failing after the provider has made the refund. */
  function countingGateway(options: { failAfterRefund?: boolean } = {}) {
    const inner = new TestGateway();
    const calls = { refund: 0 };
    const wrapped: PaymentGateway = Object.assign(Object.create(Object.getPrototypeOf(inner)), inner, {
      async refund(input: Parameters<PaymentGateway["refund"]>[0]) {
        calls.refund += 1;
        const made = await inner.refund(input);
        if (options.failAfterRefund) throw new GatewayError("TEST: connection dropped after the provider made the refund");
        return made;
      },
    });
    return { wrapped, calls };
  }

  it("sends one refund when the same request arrives twice at once", async () => {
    const reference = await paidOrder(handle.db, ONE, now);
    const { wrapped, calls } = countingGateway();
    setGateway(wrapped);
    const body = { reference, operationId: "TEST-concurrent-refund", merchandisePaise: 1_000, reason: "TEST partial refund" };
    const results = await Promise.all([createRefund(handle.db, owner, body, now), createRefund(handle.db, owner, body, now)]);
    expect(results.every((result) => result.ok)).toBe(true);
    expect(calls.refund).toBe(1);
  });

  it("never refunds twice after a dropped connection, a quick retry and a late retry", async () => {
    const reference = await paidOrder(handle.db, ONE, now);
    const body = { reference, operationId: "TEST-dropped-refund", merchandisePaise: 1_000, reason: "TEST partial refund" };
    const dropped = countingGateway({ failAfterRefund: true });
    setGateway(dropped.wrapped);
    expect(await createRefund(handle.db, owner, body, now)).toMatchObject({ ok: false, code: "gateway_unavailable" });
    expect(dropped.calls.refund).toBe(1);

    const retry = countingGateway();
    setGateway(retry.wrapped);
    // A quick retry finds the first attempt still in flight and sends nothing.
    expect(await createRefund(handle.db, owner, body, later(1))).toMatchObject({ ok: true, replayed: true, refund: { state: "requested" } });
    // After the claim lapses, the provider is asked first and already has it.
    const late = new Date(now.getTime() + REFUND_CLAIM_MS + 60_000);
    expect(await createRefund(handle.db, owner, body, late)).toMatchObject({ ok: true, refund: { state: "completed" } });
    expect(retry.calls.refund).toBe(0);
  });
});

describe("4: payment start and retry are safe to repeat at once", () => {
  it("keeps one provider order when two retries race", async () => {
    failNextTestOrder();
    const row = await unpaidOrder();
    expect(row.providerOrderId).toBeNull();
    const [a, b] = await Promise.all([preparePayment(handle.db, row, later(1)), preparePayment(handle.db, row, later(1))]);
    if (!a.ok || !b.ok) throw new Error("retry failed");
    const stored = (await orderByReference(handle.db, row.reference))!;
    expect(a.checkout?.providerOrderId).toBe(stored.providerOrderId);
    expect(b.checkout?.providerOrderId).toBe(stored.providerOrderId);
  });
});

describe("5: an expired order's offer code is checked again on retry", () => {
  const offer = { kind: "flat", value: 1_000, startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-31T00:00:00Z" };

  it("refuses the retry when the code has been used up meanwhile, and holds no stock", async () => {
    expect(await createCoupon(handle.db, owner, { ...offer, code: "TESTONCE", maxUses: 1 })).toMatchObject({ ok: true });
    const first = await unpaidOrder({ couponCode: "TESTONCE" });
    await expireHolds(handle.db, later(30));
    expect((await orderByReference(handle.db, first.reference))!.paymentStatus).toBe("expired");
    const second = await unpaidOrder({ couponCode: "TESTONCE", at: later(31), email: "second@example.test" });
    expect(second.couponCode).toBe("TESTONCE");

    const retried = await preparePayment(handle.db, (await orderByReference(handle.db, first.reference))!, later(32));
    expect(retried).toMatchObject({ ok: false, code: "coupon_unavailable" });
    expect((await orderByReference(handle.db, first.reference))!.paymentStatus).toBe("expired");
    expect(await liveHolds(first.id)).toHaveLength(0);
    const [coupon] = await handle.db.select().from(coupons).where(eq(coupons.code, "TESTONCE"));
    expect(coupon.usedCount).toBe(1);
    await expireHolds(handle.db, later(60));
  });

  it("refuses the retry when the code has ended", async () => {
    expect(await createCoupon(handle.db, owner, { ...offer, code: "TESTSHORT", endsAt: "2026-12-05T07:00:00Z" })).toMatchObject({ ok: true });
    const row = await unpaidOrder({ couponCode: "TESTSHORT" });
    await expireHolds(handle.db, later(30));
    expect(await preparePayment(handle.db, (await orderByReference(handle.db, row.reference))!, later(90))).toMatchObject({ ok: false, code: "coupon_unavailable" });
  });

  it("allows the retry while the code is still valid", async () => {
    expect(await createCoupon(handle.db, owner, { ...offer, code: "TESTSTILL" })).toMatchObject({ ok: true });
    const row = await unpaidOrder({ couponCode: "TESTSTILL" });
    await expireHolds(handle.db, later(30));
    expect(await preparePayment(handle.db, (await orderByReference(handle.db, row.reference))!, later(31))).toMatchObject({ ok: true });
    expect(await liveHolds(row.id)).toHaveLength(1);
  });
});

describe("8 and 9: interrupted jobs recover without sending twice, and health reports them", () => {
  it("re-runs a job left running past its lease, and records its message once", async () => {
    await handle.db.update(jobs).set({ status: "done" }).where(eq(jobs.status, "queued"));
    sent.length = 0;
    const at = later(200);
    await queueMessage(handle.db, { channel: "email", destination: "lease@example.test", template: "owner_alert", orderId: null, summary: "TEST lease" }, "TEST-lease", at);
    expect(await runDueJobs(handle.db, at)).toEqual({ ran: 1, failed: 0 });
    const [job] = await handle.db.select().from(jobs).where(eq(jobs.dedupeKey, "TEST-lease"));

    // As if the server stopped after sending but before marking the job done.
    await handle.db.update(jobs).set({ status: "running", lockedUntil: new Date(at.getTime() + 60_000) }).where(eq(jobs.id, job.id));
    const stopped = new Date(at.getTime() + 10 * 60_000);
    expect((await health(handle.db, stopped)).checks.jobs.stuck).toBe(1);
    expect((await health(handle.db, stopped)).problems.join(" ")).toMatch(/stopped mid-run/);

    expect(await runDueJobs(handle.db, stopped)).toEqual({ ran: 1, failed: 0 });
    expect(sent.filter((message) => message.destination === "lease@example.test")).toHaveLength(1);
    expect(await handle.db.select().from(notifications).where(eq(notifications.jobId, job.id))).toHaveLength(1);
    const [done] = await handle.db.select().from(jobs).where(eq(jobs.id, job.id));
    expect(done).toMatchObject({ status: "done", lockedUntil: null });
    expect((await health(handle.db, stopped)).checks.jobs.stuck).toBe(0);
  });

  it("does not take a job another worker is still running", async () => {
    const at = later(300);
    await queueMessage(handle.db, { channel: "email", destination: "busy@example.test", template: "owner_alert", orderId: null, summary: "TEST busy" }, "TEST-busy", at);
    await handle.db.update(jobs).set({ status: "running", lockedUntil: new Date(at.getTime() + 60_000) }).where(eq(jobs.dedupeKey, "TEST-busy"));
    expect(await runDueJobs(handle.db, at)).toEqual({ ran: 0, failed: 0 });
  });

  it("reports how payments are set up", async () => {
    expect((await health(handle.db, now)).checks.payments).toBe("test_gateway");
  });
});

describe("12: tracking codes go by email only", () => {
  it("refuses a mobile number plainly and never queues an SMS", async () => {
    const reference = await paidOrder(handle.db, ONE, now);
    expect(await requestTrackingCode(handle.db, { reference, contact: CONTACT.phone }, now)).toMatchObject({ ok: false, code: "email_required" });
    expect(await requestTrackingCode(handle.db, { reference, contact: CONTACT.email }, now)).toMatchObject({ ok: true });
    const queued = await handle.db.select().from(jobs);
    expect(queued.some((job) => (job.payload as Message).channel === "sms")).toBe(false);
  });
});

describe("6: a paid order's states stay consistent", () => {
  it("never marks a paid order cancelled by the unpaid-cancel action", async () => {
    const reference = await paidOrder(handle.db, ONE, now);
    expect(await cancelUnpaidOrder(handle.db, owner, reference, { reason: "TEST" })).toMatchObject({ ok: false, code: "wrong_state" });
    const [row] = await handle.db.select().from(orders).where(eq(orders.reference, reference));
    expect(row).toMatchObject({ paymentStatus: "paid", fulfilmentStatus: "unfulfilled" });
  });
});
