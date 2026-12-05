/**
 * The in-memory commerce rules that Phase 3 moves into the database.
 * These tests pin today's behaviour so the port can be checked against them.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  forceHoldExpiryForTests,
  importChannelOrders,
  placeOrder,
  planPick,
  postRefund,
  quoteCart,
  resetForTests,
} from "@/lib/commerce";
import { SIGNOFF_DAY } from "./helpers";

beforeEach(() => resetForTests());

const now = SIGNOFF_DAY;

function quoteVersion(fixture: "race-pack" | "staging-day1", lines: unknown) {
  const quote = quoteCart({ fixture, pin: "500001", lines, now });
  if (!quote.ok) throw new Error(quote.message);
  return quote.quoteVersion;
}

describe("lot picking", () => {
  it("picks earliest expiry first and never held, expired or unreleased lots", () => {
    const plan = planPick("PICK-PACK", 4, now);
    expect(plan).toEqual({
      ok: true,
      picks: [
        { lotId: "PICK-EARLY", quantity: 2 },
        { lotId: "PICK-LATE", quantity: 2 },
      ],
    });
    expect(planPick("PICK-PACK", 5, now)).toMatchObject({ ok: false });
  });
});

describe("orders", () => {
  const raceLines = [{ sku: "RACE-PACK", quantity: 1 }];

  it("lets exactly one of two orders reserve the last pack", () => {
    const version = quoteVersion("race-pack", raceLines);
    const base = { fixture: "race-pack" as const, pin: "500001", challenge: "1234", lines: raceLines, quoteVersion: version, now };
    const first = placeOrder({ ...base, idempotencyKey: "order-key-A" });
    const second = placeOrder({ ...base, idempotencyKey: "order-key-B" });
    expect(first.ok).toBe(true);
    expect(second).toMatchObject({ ok: false, status: 409 });
  });

  it("returns the original order when the same request is retried", () => {
    const version = quoteVersion("race-pack", raceLines);
    const input = { fixture: "race-pack" as const, pin: "500001", challenge: "1234", lines: raceLines, quoteVersion: version, now, idempotencyKey: "retry-key-1" };
    const first = placeOrder(input);
    const retry = placeOrder(input);
    expect(retry).toMatchObject({ ok: true, replayed: true });
    if (first.ok && retry.ok) expect(retry.order.id).toBe(first.order.id);
    expect(placeOrder({ ...input, challenge: "9999" })).toMatchObject({ ok: false, code: "idempotency_conflict" });
  });

  it("frees stock when the 15-minute hold expires", () => {
    const version = quoteVersion("race-pack", raceLines);
    const first = placeOrder({ fixture: "race-pack", pin: "500001", challenge: "1234", lines: raceLines, quoteVersion: version, now, idempotencyKey: "hold-key-1" });
    if (!first.ok) throw new Error("first order failed");
    forceHoldExpiryForTests(first.order.id);
    expect(quoteCart({ fixture: "race-pack", pin: "500001", lines: raceLines, now }).ok).toBe(true);
  });

  it("refuses an unserviceable PIN and draft products", () => {
    expect(quoteCart({ fixture: "catalogue", pin: "110001", lines: [{ sku: "KF-PALLI-100", quantity: 1 }], now })).toMatchObject({
      ok: false,
      code: "pin_not_serviceable",
    });
    expect(quoteCart({ fixture: "catalogue", pin: "500001", lines: [{ sku: "KF-PALLI-100", quantity: 1 }], now })).toMatchObject({
      ok: false,
      code: "not_purchasable",
    });
  });
});

describe("refunds and imports", () => {
  it("caps refunds at the remaining balance and replays by operation id", () => {
    resetForTests();
    const lines = [{ sku: "STAGING-PODI", quantity: 2 }];
    const placed = placeOrder({
      fixture: "staging-day1",
      pin: "500001",
      challenge: "1234",
      lines,
      quoteVersion: quoteVersion("staging-day1", lines),
      now,
      idempotencyKey: "refund-order-1",
    });
    if (!placed.ok) throw new Error("order failed");
    // Mark paid via the internal state the webhook would set.
    (globalThis as unknown as { __karthikeyaFoodsCommerce: { orders: Array<{ id: string; status: string }> } })
      .__karthikeyaFoodsCommerce.orders.find((order) => order.id === placed.order.id)!.status = "paid";

    const refund = { orderId: placed.order.id, operationId: "rf-1", merchandisePaise: 9_000, taxPaise: 450, reason: "Damaged pack" };
    expect(postRefund(refund)).toMatchObject({ ok: true, replayed: false });
    expect(postRefund(refund)).toMatchObject({ ok: true, replayed: true });
    expect(postRefund({ ...refund, operationId: "rf-2", merchandisePaise: 9_001 })).toMatchObject({ code: "exceeds_balance" });
  });

  it("previews imports, then rejects a duplicate offline order", () => {
    const rows = [{ channel: "retail", externalOrderId: "SHOP-1", sku: "KF-PALLI-100", amountPaise: 10_000, saleDate: "2026-12-05" }];
    expect(importChannelOrders(rows, true)).toMatchObject({ committed: 0 });
    expect(importChannelOrders(rows, false)).toMatchObject({ committed: 1 });
    const again = importChannelOrders(rows, false);
    expect(again).toMatchObject({ committed: 0 });
    if (again.ok) expect(again.results[0]).toMatchObject({ ok: false, reason: "Duplicate channel order." });
  });
});
