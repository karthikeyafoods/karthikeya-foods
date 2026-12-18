/**
 * The sign-off's commerce trial against a real (in-memory) Postgres:
 * server-side quote, guest order, payment and replays, the race for the last
 * pack, holds that expire and late payments, tracking ownership, accounts,
 * and refunds. Prices, PINs and lots are TEST DATA (see store-fixture.ts).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Actor } from "@/lib/catalogue-store";
import { financeEvents, jobs, lots, notifications, orders, reservations } from "@/lib/db/schema";
import { savePackSettings, createCoupon } from "@/lib/store/admin";
import { accountView, buyAgain, readCustomer, requestSignInCode, requestTrackingCode, verifySignInCode, verifyTrackingCode } from "@/lib/store/customers";
import { failNextTestOrder, signTestWebhook, simulateTestPayment } from "@/lib/store/gateway";
import { availableUnits, setLotState } from "@/lib/store/inventory";
import { runDueJobs, setNotifier, type Message } from "@/lib/store/jobs";
import { orderByReference, placeOrder, verifyOrderToken, type PlaceResult } from "@/lib/store/orders";
import { applyCapture, confirmCheckout, expireHolds, handleWebhook, preparePayment, syncPayment } from "@/lib/store/payments";
import { buildQuote, packAvailability, publicQuote } from "@/lib/store/quote";
import { savePackDetails, saveProductSettings } from "@/lib/catalogue-admin";
import { createRefund } from "@/lib/store/refunds";
import { freshDb, SIGNOFF_DAY } from "./helpers";
import { ADDRESS, CONTACT, FAR_PIN, readyStore, stockLot, TEST_PIN, UNLISTED_PIN } from "./store-fixture";

let handle: Awaited<ReturnType<typeof freshDb>>;
let owner: Actor;
const sent: Message[] = [];
const now = new Date(SIGNOFF_DAY);
const later = (minutes: number) => new Date(SIGNOFF_DAY + minutes * 60_000);

beforeAll(async () => {
  handle = await freshDb();
  ({ owner } = await readyStore(handle.db));
  setNotifier({ name: "test", send: async (message) => void sent.push(message) });
});
afterAll(async () => {
  setNotifier(null);
  await handle.close();
});
beforeEach(() => {
  sent.length = 0;
});

let keyCounter = 0;
const newKey = () => `test-key-${++keyCounter}-${Date.now()}`;

async function quoteFor(lines: unknown, pin = TEST_PIN, couponCode?: string, at = now) {
  const quote = await buildQuote(handle.db, { lines, pin, couponCode }, at);
  if (!quote.ok) throw new Error(`${quote.code}: ${quote.message}`);
  return publicQuote(quote);
}

async function order(lines: unknown, options: { key?: string; at?: Date; couponCode?: string; contact?: object } = {}): Promise<PlaceResult> {
  const at = options.at ?? now;
  const quote = await quoteFor(lines, TEST_PIN, options.couponCode, at);
  return placeOrder(
    handle.db,
    { idempotencyKey: options.key ?? newKey(), lines, pin: TEST_PIN, couponCode: options.couponCode, quoteVersion: quote.quoteVersion, contact: options.contact ?? CONTACT, address: ADDRESS },
    at,
  );
}

function placed(result: PlaceResult) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result;
}

async function pay(reference: string, at = now) {
  const row = (await orderByReference(handle.db, reference))!;
  const simulated = simulateTestPayment(row.providerOrderId!, "captured")!;
  return confirmCheckout(handle.db, row, { providerOrderId: row.providerOrderId, paymentId: simulated.paymentId, signature: simulated.signature }, at);
}

describe("quote", () => {
  it("prices on the server with GST included, delivery fee and a quote version", async () => {
    const quote = await quoteFor([{ sku: "KF-PALLI-100", quantity: 2 }]);
    expect(quote).toMatchObject({
      merchandiseGrossPaise: 25_800,
      discountPaise: 0,
      shippingPaise: 4_000,
      taxPaise: 1_229, // 25800 × 5 / 105, rounded
      grandTotalPaise: 29_800,
      delivery: { feePaise: 4_000, etaDays: 3 },
    });
    expect(quote.lines[0]).toMatchObject({ sku: "KF-PALLI-100", unitPricePaise: 12_900, mrpPaise: 13_900 });
    expect(quote.quoteVersion).toMatch(/^[0-9a-f]{20}$/);
    expect(JSON.stringify(quote)).not.toMatch(/trade|cost/i);
  });

  it("checks the PIN list and each pack's delivery rules", async () => {
    expect(await buildQuote(handle.db, { lines: [{ sku: "KF-PALLI-100", quantity: 1 }], pin: "12345" }, now)).toMatchObject({ ok: false, status: 400 });
    expect(await buildQuote(handle.db, { lines: [{ sku: "KF-PALLI-100", quantity: 1 }], pin: UNLISTED_PIN }, now)).toMatchObject({ ok: false, code: "pin_not_serviceable" });
    await savePackSettings(handle.db, owner, "KF-HORSE-100", { deliveryRules: { allowedPinPrefixes: ["50"] } });
    const far = await buildQuote(handle.db, { lines: [{ sku: "KF-HORSE-100", quantity: 1 }], pin: FAR_PIN }, now);
    expect(far).toMatchObject({ ok: false, code: "not_purchasable", details: { blockers: [{ code: "pin_not_allowed" }] } });
    await savePackSettings(handle.db, owner, "KF-HORSE-100", { deliveryRules: null });
  });

  it("refuses drafts, pending prices and more than is in stock", async () => {
    const result = await buildQuote(
      handle.db,
      { lines: [{ sku: "KF-IDLI-100", quantity: 1 }, { sku: "KF-PALLI-100", quantity: 13 }], pin: TEST_PIN },
      now,
    );
    expect(result).toMatchObject({ ok: false, code: "not_purchasable" });
    if (!result.ok) {
      const blockers = (result.details as { blockers: Array<{ sku: string; code: string; available?: number }> }).blockers;
      expect(blockers).toEqual([
        expect.objectContaining({ sku: "KF-IDLI-100", code: "not_available" }),
        expect.objectContaining({ sku: "KF-PALLI-100", code: "insufficient_stock", available: 12 }),
      ]);
    }
  });

  it("refuses a pack or product taken off the website, even from an old basket", async () => {
    const blocked = async () => {
      const result = await buildQuote(handle.db, { lines: [{ sku: "KF-PALLI-100", quantity: 1 }], pin: TEST_PIN }, now);
      return result.ok ? "ok" : (result.details as { blockers: Array<{ code: string }> }).blockers[0].code;
    };
    expect(await blocked()).toBe("ok");
    expect(await savePackDetails(handle.db, owner, "KF-PALLI-100", { availableOnline: false })).toEqual({ ok: true });
    expect(await blocked()).toBe("not_available");
    expect((await packAvailability(handle.db, ["KF-PALLI-100"], now)).get("KF-PALLI-100")).toEqual({ sellable: false, available: 0 });
    expect(await savePackDetails(handle.db, owner, "KF-PALLI-100", { availableOnline: true })).toEqual({ ok: true });
    expect(await saveProductSettings(handle.db, owner, "palli-karam-podi", { availableOnline: false })).toEqual({ ok: true });
    expect(await blocked()).toBe("not_available");
    expect(await saveProductSettings(handle.db, owner, "palli-karam-podi", { availableOnline: true })).toEqual({ ok: true });
    expect(await blocked()).toBe("ok");
  });

  it("applies a dated coupon before working out the tax, and explains one that does not apply", async () => {
    await createCoupon(handle.db, owner, { code: "test10", kind: "percent", value: 1_000, skus: ["KF-PALLI-100"], startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-31T00:00:00Z" });
    const quote = await quoteFor([{ sku: "KF-PALLI-100", quantity: 2 }], TEST_PIN, "TEST10");
    expect(quote).toMatchObject({ discountPaise: 2_580, taxPaise: 1_106, grandTotalPaise: 27_220, coupon: { code: "TEST10", applied: true } });
    const ended = await quoteFor([{ sku: "KF-PALLI-100", quantity: 2 }], TEST_PIN, "TEST10", new Date("2027-01-02T00:00:00Z"));
    expect(ended).toMatchObject({ discountPaise: 0, coupon: { applied: false, message: "This code has ended." } });
  });
});

describe("stock", () => {
  it("counts only released, in-date lots", async () => {
    await stockLot(handle.db, owner, "KF-HORSE-100", "HG-UNRELEASED", 5, "2027-06-30", false);
    await stockLot(handle.db, owner, "KF-HORSE-100", "HG-HELD", 5);
    await setLotState(handle.db, owner, "HG-HELD", "held", "TEST: label check");
    await stockLot(handle.db, owner, "KF-HORSE-100", "HG-OLD", 5, "2026-12-10");
    const [variantId] = (await handle.db.select({ id: lots.variantId }).from(lots).where(eq(lots.lotCode, "HG-ONE")));
    expect((await availableUnits(handle.db, [variantId.id], now)).get(variantId.id)).toBe(6);
    // After HG-OLD's best-before (India date), it no longer counts.
    expect((await availableUnits(handle.db, [variantId.id], new Date("2026-12-10T19:00:00Z"))).get(variantId.id)).toBe(1);
    await setLotState(handle.db, owner, "HG-OLD", "held", "TEST: keep the race at one pack");
  });
});

describe("guest order", () => {
  let reference: string;

  it("holds stock earliest best-before first and returns checkout details", async () => {
    const result = placed(await order([{ sku: "KF-PALLI-100", quantity: 3 }], { key: "guest-order-key-1" }));
    reference = result.order.reference;
    expect(result.status).toBe(201);
    expect(reference).toMatch(/^KF-[A-Z0-9]{7}$/);
    expect(result.order).toMatchObject({ paymentStatus: "pending", grandTotalPaise: 3 * 12_900 + 4_000, canPay: true });
    expect(result.payment).toMatchObject({ provider: "test", amountPaise: 42_700, currency: "INR", reference });
    const row = (await orderByReference(handle.db, reference))!;
    expect(verifyOrderToken(row.id, result.orderToken)).toBe(true);
    expect(verifyOrderToken(row.id, result.orderToken, Date.now() + 31 * 86_400_000)).toBe(false);
    const held = await handle.db
      .select({ lot: lots.lotCode, quantity: reservations.quantity })
      .from(reservations)
      .innerJoin(lots, eq(lots.id, reservations.lotId))
      .where(eq(reservations.orderId, row.id));
    expect(held.sort((a, b) => a.lot.localeCompare(b.lot))).toEqual([
      { lot: "PK-EARLY", quantity: 2 },
      { lot: "PK-LATE", quantity: 1 },
    ]);
  });

  it("returns the same order when the request is retried, and refuses a changed request with the same key", async () => {
    const retry = placed(await order([{ sku: "KF-PALLI-100", quantity: 3 }], { key: "guest-order-key-1" }));
    expect(retry).toMatchObject({ status: 200, replayed: true, order: { reference } });
    const changed = await order([{ sku: "KF-PALLI-100", quantity: 1 }], { key: "guest-order-key-1" });
    expect(changed).toMatchObject({ ok: false, status: 409, code: "idempotency_conflict" });
  });

  it("refuses a stale quote and sends the new one", async () => {
    const result = await placeOrder(
      handle.db,
      { idempotencyKey: newKey(), lines: [{ sku: "KF-PALLI-100", quantity: 1 }], pin: TEST_PIN, quoteVersion: "0000000000", contact: CONTACT, address: ADDRESS },
      now,
    );
    expect(result).toMatchObject({ ok: false, status: 409, code: "quote_changed", details: { quote: { grandTotalPaise: 16_900 } } });
  });

  it("checks contact details", async () => {
    const result = await order([{ sku: "KF-PALLI-100", quantity: 1 }], { contact: { name: "", email: "nope", phone: "12" } });
    expect(result).toMatchObject({ ok: false, status: 400, details: { fields: { name: expect.any(String), email: expect.any(String), phone: expect.any(String) } } });
  });

  it("is paid once, however many times the capture is reported", async () => {
    const confirmed = await pay(reference);
    expect(confirmed).toMatchObject({ ok: true, status: "paid", processing: false });
    const row = (await orderByReference(handle.db, reference))!;
    expect(row.paymentStatus).toBe("paid");

    const body = JSON.stringify({
      event: "payment.captured",
      payload: { payment: { entity: { id: row.providerPaymentId, order_id: row.providerOrderId, amount: row.grandTotalPaise, currency: "INR", status: "captured" } } },
    });
    expect(await handleWebhook(handle.db, body, "bad", "evt_1", now)).toMatchObject({ ok: false, code: "bad_signature" });
    expect(await handleWebhook(handle.db, body, signTestWebhook(body), "evt_1", now)).toMatchObject({ ok: true, duplicate: false, outcome: "already_applied" });
    expect(await handleWebhook(handle.db, body, signTestWebhook(body), "evt_1", now)).toMatchObject({ ok: true, duplicate: true });

    const captures = await handle.db.select().from(financeEvents).where(and(eq(financeEvents.orderId, row.id), eq(financeEvents.kind, "capture")));
    expect(captures).toHaveLength(1);
    expect(captures[0]).toMatchObject({ amountPaise: 42_700, effectiveDate: "2026-12-05" });

    await runDueJobs(handle.db, later(1));
    expect(sent.map((message) => message.template)).toContain("order_confirmed");
    expect(await handle.db.select().from(notifications).where(eq(notifications.orderId, row.id))).toHaveLength(1);
  });

  it("flags a payment for the wrong amount for review", async () => {
    const result = placed(await order([{ sku: "KF-PALLI-100", quantity: 1 }]));
    const row = (await orderByReference(handle.db, result.order.reference))!;
    const outcome = await handle.db.transaction((tx) => applyCapture(tx, row.providerOrderId!, { id: "pay_wrong_amount", amountPaise: 100, currency: "INR" }, now));
    expect(outcome).toBe("review");
    expect((await orderByReference(handle.db, row.reference))!.reviewReason).toMatch(/does not match/);
  });
});

describe("the last pack", () => {
  it("goes to exactly one of two simultaneous checkouts", async () => {
    const lines = [{ sku: "KF-HORSE-100", quantity: 1 }];
    const quote = await quoteFor(lines);
    const attempt = (key: string, email: string) =>
      placeOrder(handle.db, { idempotencyKey: key, lines, pin: TEST_PIN, quoteVersion: quote.quoteVersion, contact: { ...CONTACT, email }, address: ADDRESS }, now);
    const results = await Promise.all([attempt("race-key-A-123", "a@example.test"), attempt("race-key-B-123", "b@example.test")]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toMatchObject({ status: expect.any(Number) });
    expect([409, 422]).toContain((results.find((result) => !result.ok) as { status: number }).status);
  });
});

describe("pending payment, retry and hold expiry", () => {
  it("keeps the order payable after a failed attempt, and extends the hold on retry", async () => {
    const result = placed(await order([{ sku: "KF-PALLI-100", quantity: 1 }]));
    const row = (await orderByReference(handle.db, result.order.reference))!;
    simulateTestPayment(row.providerOrderId!, "failed");
    await syncPayment(handle.db, row, later(2));
    const afterFail = (await orderByReference(handle.db, row.reference))!;
    expect(afterFail).toMatchObject({ paymentStatus: "pending", lastPaymentError: "Test payment declined." });

    const retry = await preparePayment(handle.db, afterFail, later(10));
    expect(retry).toMatchObject({ ok: true, checkout: { providerOrderId: row.providerOrderId } });
    expect((await orderByReference(handle.db, row.reference))!.holdExpiresAt!.getTime()).toBe(later(25).getTime());
  });

  it("asks the provider before releasing a hold, and does not release a paid order", async () => {
    const result = placed(await order([{ sku: "KF-PALLI-100", quantity: 1 }]));
    const row = (await orderByReference(handle.db, result.order.reference))!;
    simulateTestPayment(row.providerOrderId!, "captured"); // paid, but the browser never came back
    const tally = await expireHolds(handle.db, later(30));
    expect(tally.paid).toBeGreaterThanOrEqual(1);
    expect((await orderByReference(handle.db, row.reference))!.paymentStatus).toBe("paid");
  });

  it("releases an unpaid hold, then takes a late payment if the stock is still there", async () => {
    const result = placed(await order([{ sku: "KF-PALLI-100", quantity: 1 }], { at: later(60) }));
    const row = (await orderByReference(handle.db, result.order.reference))!;
    await expireHolds(handle.db, later(90));
    expect((await orderByReference(handle.db, row.reference))!.paymentStatus).toBe("expired");
    expect(await handle.db.select().from(reservations).where(and(eq(reservations.orderId, row.id), eq(reservations.status, "live")))).toHaveLength(0);

    simulateTestPayment(row.providerOrderId!, "captured");
    await syncPayment(handle.db, row, later(95));
    expect((await orderByReference(handle.db, row.reference))!.paymentStatus).toBe("paid");
    expect(await handle.db.select().from(reservations).where(and(eq(reservations.orderId, row.id), eq(reservations.status, "live")))).toHaveLength(1);
  });

  it("sends a late payment to review when the stock has gone, and tells the owner", async () => {
    // Make the horse gram pack free again by expiring the race winner's hold.
    await expireHolds(handle.db, later(200));
    const first = placed(await order([{ sku: "KF-HORSE-100", quantity: 1 }], { at: later(210) }));
    const row = (await orderByReference(handle.db, first.order.reference))!;
    await expireHolds(handle.db, later(240));
    placed(await order([{ sku: "KF-HORSE-100", quantity: 1 }], { at: later(241), contact: { ...CONTACT, email: "second@example.test" } }));

    simulateTestPayment(row.providerOrderId!, "captured");
    await syncPayment(handle.db, row, later(242));
    const reviewed = (await orderByReference(handle.db, row.reference))!;
    expect(reviewed.paymentStatus).toBe("late_capture_review");
    const queued = await handle.db.select().from(jobs);
    expect(queued.some((job) => (job.payload as { template?: string }).template === "owner_alert" && (job.payload as { destination?: string }).destination === "owner@kf.test")).toBe(true);
  });

  it("lets the customer retry when the provider was unreachable at checkout", async () => {
    failNextTestOrder();
    const result = placed(await order([{ sku: "KF-PALLI-100", quantity: 1 }]));
    expect(result.payment).toBeNull();
    expect(result.paymentError).toMatch(/payment provider/);
    const row = (await orderByReference(handle.db, result.order.reference))!;
    expect(row.paymentStatus).toBe("unpaid");
    expect(await preparePayment(handle.db, row, later(1))).toMatchObject({ ok: true, checkout: { provider: "test" } });
  });
});

describe("tracking a guest order", () => {
  it("only sends a code to the contact recorded on the order, with the same reply either way", async () => {
    const [paid] = await handle.db.select().from(orders).where(eq(orders.paymentStatus, "paid")).limit(1);
    const wrong = await requestTrackingCode(handle.db, { reference: paid.reference, contact: "someone@else.test" }, now);
    const unknown = await requestTrackingCode(handle.db, { reference: "KF-ZZZZZZZ", contact: CONTACT.email }, now);
    const right = await requestTrackingCode(handle.db, { reference: paid.reference.toLowerCase(), contact: CONTACT.email.toUpperCase() }, now);
    for (const reply of [wrong, unknown, right]) expect(reply).toMatchObject({ ok: true, message: expect.stringContaining("If those details match") });

    await runDueJobs(handle.db, later(1));
    const codes = sent.filter((message) => message.template === "track_code");
    expect(codes).toHaveLength(1);
    expect(codes[0]).toMatchObject({ template: "track_code", destination: CONTACT.email, code: expect.stringMatching(/^\d{6}$/) });
    const logged = await handle.db.select().from(notifications).where(eq(notifications.template, "track_code"));
    expect(logged.every((row) => !/\d{6}/.test(row.summary))).toBe(true);

    if (!wrong.ok || !right.ok) throw new Error("unexpected");
    expect(await verifyTrackingCode(handle.db, { challengeId: wrong.challengeId, code: codes[0].code }, now)).toMatchObject({ ok: false, status: 401 });
    expect(await verifyTrackingCode(handle.db, { challengeId: right.challengeId, code: "000000" === codes[0].code ? "111111" : "000000" }, now)).toMatchObject({ ok: false });
    const verified = await verifyTrackingCode(handle.db, { challengeId: right.challengeId, code: codes[0].code }, now);
    expect(verified).toMatchObject({ ok: true, reference: paid.reference });
    if (verified.ok) expect(verifyOrderToken(paid.id, verified.orderToken, SIGNOFF_DAY + 3600_000)).toBe(true);
    // A code works once.
    expect(await verifyTrackingCode(handle.db, { challengeId: right.challengeId, code: codes[0].code }, now)).toMatchObject({ ok: false });
  });
});

describe("accounts", () => {
  it("signs in by email code and shows orders placed with that email", async () => {
    const asked = await requestSignInCode(handle.db, CONTACT.email, now);
    if (!asked.ok) throw new Error(asked.message);
    await runDueJobs(handle.db, later(1));
    const code = sent.find((message) => message.template === "sign_in_code")!.code!;
    const session = await verifySignInCode(handle.db, { challengeId: asked.challengeId, code }, now);
    if (!session.ok) throw new Error(session.message);
    const customer = (await readCustomer(handle.db, session.token, now))!;
    expect(customer.email).toBe(CONTACT.email);
    const view = await accountView(handle.db, customer);
    expect(view.orders.length).toBeGreaterThan(0);
    expect(view.orders.every((row) => row.reference.startsWith("KF-"))).toBe(true);

    const paid = view.orders.find((row) => row.paymentStatus === "paid")!;
    const again = await buyAgain(handle.db, customer, paid.reference, now);
    expect(again?.[0]).toMatchObject({ sku: "KF-PALLI-100", currentUnitPricePaise: 12_900, status: expect.stringMatching(/same|limited/) });
  });
});

describe("refunds", () => {
  it("refunds through the provider once per operation id, within the order balance", async () => {
    const [paid] = await handle.db.select().from(orders).where(and(eq(orders.paymentStatus, "paid"), eq(orders.contactEmail, CONTACT.email))).limit(1);
    const input = { reference: paid.reference, operationId: "refund-op-0001", merchandisePaise: 5_000, taxPaise: 250, reason: "TEST: damaged jar" };
    const first = await createRefund(handle.db, owner, input, now);
    expect(first).toMatchObject({ ok: true, status: 201, refund: { state: "completed", totalPaise: 5_250 } });
    expect(await createRefund(handle.db, owner, input, now)).toMatchObject({ ok: true, replayed: true });
    expect(await createRefund(handle.db, owner, { ...input, merchandisePaise: 1 }, now)).toMatchObject({ ok: false, code: "idempotency_conflict" });
    expect(await createRefund(handle.db, owner, { ...input, operationId: "refund-op-0002", merchandisePaise: 999_999 }, now)).toMatchObject({ ok: false, code: "exceeds_balance" });

    const ledger = await handle.db.select().from(financeEvents).where(and(eq(financeEvents.orderId, paid.id), eq(financeEvents.kind, "refund")));
    expect(ledger.map((row) => row.amountPaise)).toEqual([-5_250]);
    expect((await orderByReference(handle.db, paid.reference))!.refundStatus).toBe("partial");
  });
});
