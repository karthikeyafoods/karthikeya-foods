/**
 * Payments (sign-off: Payments, Holds).
 *
 * - A captured payment is applied once (by payment id), whichever arrives
 *   first: the browser's confirmation, "Check payment status", the webhook,
 *   or the hold-expiry worker. Amount and currency must match the order.
 * - Each capture is a finance ledger row.
 * - Stock held for an unpaid order is released only by the worker, and only
 *   after asking the provider whether the customer has paid.
 * - If money arrives after the hold was released, the stock is held again
 *   when possible; otherwise the order goes to late-capture review and the
 *   owner is told, never silently cancelled.
 * - "Authorized" (not yet captured) counts as pending.
 */
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "../db";
import { coupons, financeEvents, orderLines, orders, paymentEvents } from "../db/schema";
import { env } from "../env";
import { fail, istDate, type Exec, type Failure } from "./common";
import { gateway, GatewayError, type GatewayPayment, type PaymentGateway } from "./gateway";
import { extendReservations, liveReservations, releaseReservations, reserveForOrder } from "./inventory";
import { alertOwners, queueMessage } from "./jobs";
import type { OrderRow } from "./orders";
import { discountGiven } from "./quote";
import { applyProviderRefund } from "./refunds";
import { formatInr } from "../money";

export type CheckoutParams = {
  provider: PaymentGateway["name"];
  keyId: string;
  providerOrderId: string;
  amountPaise: number;
  currency: "INR";
  reference: string;
  prefill: { name: string | null; email: string | null; contact: string | null };
};

function checkoutParams(order: OrderRow, gw: PaymentGateway): CheckoutParams {
  return {
    provider: gw.name,
    keyId: gw.keyId,
    providerOrderId: order.providerOrderId!,
    amountPaise: order.grandTotalPaise,
    currency: "INR",
    reference: order.reference,
    prefill: { name: order.contactName, email: order.contactEmail, contact: order.contactPhone },
  };
}

async function lockOrder(tx: Exec, where: ReturnType<typeof eq>): Promise<OrderRow | null> {
  const [row] = await tx.select().from(orders).where(where).for("update");
  return row ?? null;
}

/**
 * An expired order's offer code is counted again only if it may still be
 * used: active, approved, in date, under its use limit and within its budget.
 * Returns why not, or null after counting the use. Locks the coupon row.
 */
async function reclaimCoupon(tx: Exec, order: OrderRow, now: Date): Promise<string | null> {
  if (!order.couponCode) return null;
  const [row] = await tx.select().from(coupons).where(eq(coupons.code, order.couponCode)).for("update");
  const ended = `The offer code ${order.couponCode} on this order`;
  if (!row) return `${ended} no longer exists.`;
  if (!row.active || !row.approvedAt || row.channel !== "website" || now < row.startsAt) return `${ended} is no longer active.`;
  if (now >= row.endsAt) return `${ended} has ended.`;
  if (row.maxUses != null && row.usedCount >= row.maxUses) return `${ended} has been fully used.`;
  if (row.budgetPaise != null && (await discountGiven(tx, row.code)) + order.discountPaise > row.budgetPaise) return `${ended} has reached its budget.`;
  await tx.update(coupons).set({ usedCount: sql`${coupons.usedCount} + 1` }).where(eq(coupons.code, row.code));
  return null;
}

// ---------------------------------------------------------------- capture

export type CaptureOutcome = "paid" | "already_applied" | "review" | "duplicate" | "unknown_order";

/** Apply a captured payment. Safe to call any number of times. */
export async function applyCapture(tx: Exec, providerOrderId: string, payment: Pick<GatewayPayment, "id" | "amountPaise" | "currency">, now = new Date()): Promise<CaptureOutcome> {
  const order = await lockOrder(tx, eq(orders.providerOrderId, providerOrderId));
  if (!order) return "unknown_order";
  if (order.providerPaymentId === payment.id) return "already_applied";

  await tx
    .insert(financeEvents)
    .values({
      kind: "capture",
      reference: `capture:${payment.id}`,
      effectiveDate: istDate(now),
      amountPaise: payment.amountPaise,
      orderId: order.id,
      channel: "website",
      memo: `Website order ${order.reference}`,
    })
    .onConflictDoNothing({ target: financeEvents.reference });

  if (order.providerPaymentId) {
    // A second, separate payment for an order that is already paid.
    await alertOwners(tx, order.id, `Order ${order.reference} was paid twice (${formatInr(payment.amountPaise)} extra). Refund the second payment.`, `duplicate:${payment.id}`, now);
    return "duplicate";
  }

  let review: string | null = null;
  if (order.fulfilmentStatus === "cancelled") {
    // Never revive a cancelled order: no stock is held and no confirmation is sent.
    review = "Payment arrived after the order was cancelled. Do not dispatch; refund this payment.";
  } else if (payment.currency !== "INR" || payment.amountPaise !== order.grandTotalPaise) {
    review = `Payment of ${payment.amountPaise} ${payment.currency} does not match the order total of ${order.grandTotalPaise} INR.`;
  } else {
    const held = await liveReservations(tx, order.id);
    if (held.length === 0) {
      const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id));
      const again = await reserveForOrder(
        tx,
        order.id,
        lines.map((line) => ({ variantId: line.variantId!, quantity: line.quantity })),
        new Date(now.getTime() + 365 * 24 * 3600 * 1000),
        now,
      );
      if (!again.ok) review = "Payment arrived after the stock hold ended and the stock has since been sold.";
      else if (order.couponCode && order.paymentStatus === "expired") {
        // The customer has paid the discounted price, so the use is counted even past its limit.
        await tx.update(coupons).set({ usedCount: sql`${coupons.usedCount} + 1` }).where(eq(coupons.code, order.couponCode));
      }
    }
  }

  await tx
    .update(orders)
    .set({
      paymentStatus: review ? "late_capture_review" : "paid",
      providerPaymentId: payment.id,
      paidAt: now,
      holdExpiresAt: null,
      lastPaymentError: null,
      reviewReason: review,
    })
    .where(eq(orders.id, order.id));

  if (review) {
    await alertOwners(tx, order.id, `Order ${order.reference} needs review: ${review}`, `review:${order.id}`, now);
    return "review";
  }
  if (order.contactEmail) {
    await queueMessage(
      tx,
      {
        channel: "email",
        destination: order.contactEmail,
        template: "order_confirmed",
        orderId: order.id,
        summary: `Order ${order.reference} confirmed, ${formatInr(order.grandTotalPaise)} paid.`,
      },
      `order-confirmed:${order.id}`,
      now,
    );
  }
  return "paid";
}

// ---------------------------------------------------------------- asking the provider

export type SyncResult = { status: OrderRow["paymentStatus"]; authorizedPending: boolean };

/** Ask the provider about this order's payments and apply what it says. */
export async function syncPayment(db: Db, order: OrderRow, now = new Date()): Promise<SyncResult> {
  const gw = gateway();
  if (!gw || !order.providerOrderId) return { status: order.paymentStatus, authorizedPending: false };
  const payments = await gw.fetchOrderPayments(order.providerOrderId);
  for (const payment of payments.filter((row) => row.status === "captured" || row.status === "refunded")) {
    await db.transaction((tx) => applyCapture(tx, order.providerOrderId!, payment, now));
  }
  const [fresh] = await db.select().from(orders).where(eq(orders.id, order.id));
  const authorizedPending = payments.some((row) => row.status === "authorized");
  const lastFailure = [...payments].reverse().find((row) => row.status === "failed");
  if (lastFailure && !authorizedPending && ["unpaid", "pending", "expired"].includes(fresh.paymentStatus) && fresh.lastPaymentError !== lastFailure.errorDescription) {
    await db.update(orders).set({ lastPaymentError: lastFailure.errorDescription ?? "The payment did not go through." }).where(eq(orders.id, order.id));
  }
  return { status: fresh.paymentStatus, authorizedPending };
}

// ---------------------------------------------------------------- start / retry payment

/**
 * Get an order ready to pay (first time or retry): check the provider first
 * so a customer is never charged twice, hold the stock again if the hold
 * ended, extend the hold, and make sure a provider order exists.
 */
export async function preparePayment(db: Db, order: OrderRow, now = new Date()): Promise<({ ok: true; checkout: CheckoutParams | null; status: OrderRow["paymentStatus"] }) | Failure> {
  const gw = gateway();
  if (!gw) return fail(503, "payments_unavailable", "Online payment is not available right now. Please try again later.");
  if (order.paymentStatus === "paid" || order.paymentStatus === "late_capture_review") return { ok: true, checkout: null, status: order.paymentStatus };
  if (order.fulfilmentStatus !== "unfulfilled" || order.channel !== "website") return fail(409, "not_payable", "This order cannot be paid online.");

  if (order.providerOrderId) {
    try {
      const synced = await syncPayment(db, order, now);
      if (synced.status === "paid" || synced.status === "late_capture_review") return { ok: true, checkout: null, status: synced.status };
      if (synced.authorizedPending) return fail(409, "payment_processing", "Your bank has approved a payment and it is being confirmed. Please check again in a minute.");
    } catch (error) {
      if (!(error instanceof GatewayError)) throw error;
      return fail(502, "gateway_unavailable", "We could not reach the payment provider. Please try again in a minute.");
    }
  }

  const holdExpiresAt = new Date(now.getTime() + env().holdMinutes * 60_000);
  class CouponEnded extends Error {}
  let couponMessage = "";
  const held = await db
    .transaction(async (tx) => {
    const locked = (await lockOrder(tx, eq(orders.id, order.id)))!;
    if (locked.paymentStatus === "paid" || locked.paymentStatus === "late_capture_review") return "paid" as const;
    if (locked.fulfilmentStatus !== "unfulfilled") return "not_payable" as const;
    const live = await liveReservations(tx, locked.id);
    if (live.length === 0) {
      const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, locked.id));
      const again = await reserveForOrder(tx, locked.id, lines.map((line) => ({ variantId: line.variantId!, quantity: line.quantity })), holdExpiresAt, now);
      if (!again.ok) return "sold_out" as const;
      if (locked.couponCode && locked.paymentStatus === "expired") {
        const problem = await reclaimCoupon(tx, locked, now);
        if (problem) {
          couponMessage = problem;
          throw new CouponEnded(); // rolls back the new hold
        }
      }
    } else {
      await extendReservations(tx, locked.id, holdExpiresAt);
    }
    await tx
      .update(orders)
      .set({ holdExpiresAt, paymentStatus: locked.providerOrderId ? "pending" : "unpaid" })
      .where(eq(orders.id, locked.id));
    return "held" as const;
    })
    .catch((error: unknown) => {
      if (error instanceof CouponEnded) return "coupon_ended" as const;
      throw error;
    });
  if (held === "paid") return { ok: true, checkout: null, status: "paid" };
  if (held === "not_payable") return fail(409, "not_payable", "This order cannot be paid online.");
  if (held === "coupon_ended") {
    return fail(409, "coupon_unavailable", `${couponMessage} Nothing has been charged. Please start a new basket.`);
  }
  if (held === "sold_out") {
    await db.update(orders).set({ paymentStatus: "expired", holdExpiresAt: null }).where(eq(orders.id, order.id));
    return fail(409, "sold_out", "Sorry, a pack in this order has sold out since it was placed. Nothing has been charged. Please start a new basket.");
  }

  let [current] = await db.select().from(orders).where(eq(orders.id, order.id));
  if (!current.providerOrderId) {
    try {
      const created = await gw.createOrder({ amountPaise: current.grandTotalPaise, receipt: current.reference, notes: { reference: current.reference } });
      // Two tabs retrying at once may both create a provider order; only the
      // first is kept, and both customers are sent to that one.
      const [stored] = await db
        .update(orders)
        .set({ providerOrderId: created.id, paymentProvider: gw.name, paymentStatus: "pending", lastPaymentError: null })
        .where(and(eq(orders.id, current.id), isNull(orders.providerOrderId)))
        .returning();
      [current] = stored ? [stored] : await db.select().from(orders).where(eq(orders.id, current.id));
    } catch (error) {
      if (!(error instanceof GatewayError)) throw error;
      await db.update(orders).set({ lastPaymentError: "The payment provider could not be reached." }).where(eq(orders.id, current.id));
      return fail(502, "gateway_unavailable", "We could not reach the payment provider. Your packs are held; please try paying again in a minute.");
    }
  }
  return { ok: true, checkout: checkoutParams(current, gw), status: current.paymentStatus };
}

/** The browser's Checkout handler reports success: verify the signature, then confirm with the provider. */
export async function confirmCheckout(
  db: Db,
  order: OrderRow,
  input: { providerOrderId?: unknown; paymentId?: unknown; signature?: unknown },
  now = new Date(),
): Promise<{ ok: true; status: OrderRow["paymentStatus"]; processing: boolean } | Failure> {
  const gw = gateway();
  if (!gw) return fail(503, "payments_unavailable", "Online payment is not available right now.");
  if (typeof input.paymentId !== "string" || typeof input.signature !== "string" || input.providerOrderId !== order.providerOrderId || !order.providerOrderId) {
    return fail(400, "invalid_fields", "The payment confirmation is incomplete.");
  }
  if (!gw.verifyCheckoutSignature({ providerOrderId: order.providerOrderId, paymentId: input.paymentId, signature: input.signature })) {
    return fail(400, "bad_signature", "The payment confirmation could not be verified.");
  }
  try {
    const synced = await syncPayment(db, order, now);
    return { ok: true, status: synced.status, processing: synced.status !== "paid" && synced.status !== "late_capture_review" };
  } catch (error) {
    if (!(error instanceof GatewayError)) throw error;
    // The signature proves the payment happened; the webhook or worker will apply it.
    return { ok: true, status: order.paymentStatus, processing: true };
  }
}

// ---------------------------------------------------------------- hold expiry (worker)

/**
 * Release stock held by unpaid orders whose hold has ended, after checking
 * each with the provider. A provider error keeps the hold for the next run.
 */
export async function expireHolds(db: Db, now = new Date(), limit = 50): Promise<{ expired: number; paid: number; kept: number }> {
  const due = await db
    .select()
    .from(orders)
    .where(and(inArray(orders.paymentStatus, ["unpaid", "pending", "failed"]), lt(orders.holdExpiresAt, now)))
    .limit(limit);
  const tally = { expired: 0, paid: 0, kept: 0 };
  for (const order of due) {
    try {
      const synced = await syncPayment(db, order, now);
      if (synced.status === "paid" || synced.status === "late_capture_review") {
        tally.paid += 1;
        continue;
      }
      if (synced.authorizedPending) {
        tally.kept += 1;
        continue;
      }
    } catch (error) {
      if (!(error instanceof GatewayError)) throw error;
      tally.kept += 1;
      continue;
    }
    const released = await db.transaction(async (tx) => {
      const locked = await lockOrder(tx, eq(orders.id, order.id));
      if (!locked || !["unpaid", "pending", "failed"].includes(locked.paymentStatus) || !locked.holdExpiresAt || locked.holdExpiresAt >= now) return false;
      await releaseReservations(tx, locked.id);
      await tx.update(orders).set({ paymentStatus: "expired", holdExpiresAt: null }).where(eq(orders.id, locked.id));
      if (locked.couponCode) {
        await tx
          .update(coupons)
          .set({ usedCount: sql`greatest(${coupons.usedCount} - 1, 0)` })
          .where(eq(coupons.code, locked.couponCode));
      }
      return true;
    });
    if (released) tally.expired += 1;
  }
  return tally;
}

// ---------------------------------------------------------------- webhook

type WebhookBody = {
  event?: string;
  payload?: {
    payment?: { entity?: { id: string; order_id: string; amount: number; currency: string; status: string; error_description?: string | null } };
    refund?: { entity?: { id: string; payment_id: string; amount: number; status: string; notes?: Record<string, string> | [] } };
  };
};

/** Provider webhook. Each event id is processed once; unknown events are acknowledged and ignored. */
export async function handleWebhook(
  db: Db,
  rawBody: string,
  signature: string | null,
  eventId: string | null,
  now = new Date(),
): Promise<{ ok: true; duplicate: boolean; outcome: string } | Failure> {
  const gw = gateway();
  if (!gw) return fail(503, "payments_unavailable", "No payment provider is configured.");
  if (!signature || !gw.verifyWebhook(rawBody, signature)) return fail(400, "bad_signature", "Webhook signature did not verify.");
  let body: WebhookBody;
  try {
    body = JSON.parse(rawBody) as WebhookBody;
  } catch {
    return fail(400, "invalid_fields", "Webhook body is not JSON.");
  }
  const event = body.event ?? "unknown";
  const payment = body.payload?.payment?.entity;
  const refund = body.payload?.refund?.entity;
  const id = eventId ?? `${event}:${payment?.id ?? refund?.id ?? "none"}:${payment?.status ?? refund?.status ?? ""}`;

  return db.transaction(async (tx) => {
    const [order] = payment?.order_id ? await tx.select({ id: orders.id }).from(orders).where(eq(orders.providerOrderId, payment.order_id)) : [];
    const inserted = await tx
      .insert(paymentEvents)
      .values({
        provider: gw.name,
        providerEventId: id,
        orderId: order?.id ?? null,
        kind: event,
        amountPaise: payment?.amount ?? refund?.amount ?? 0,
        currency: payment?.currency ?? "INR",
        // Only ids and states; the provider's copy of the payer's details is not kept.
        payload: { paymentId: payment?.id ?? null, providerOrderId: payment?.order_id ?? null, status: payment?.status ?? refund?.status ?? null, refundId: refund?.id ?? null },
      })
      .onConflictDoNothing({ target: paymentEvents.providerEventId })
      .returning({ id: paymentEvents.id });
    if (inserted.length === 0) return { ok: true as const, duplicate: true, outcome: "duplicate" };

    if ((event === "payment.captured" || event === "order.paid") && payment && payment.status === "captured") {
      const outcome = await applyCapture(tx, payment.order_id, { id: payment.id, amountPaise: payment.amount, currency: payment.currency }, now);
      return { ok: true as const, duplicate: false, outcome };
    }
    if (event === "payment.failed" && payment && order) {
      await tx
        .update(orders)
        .set({ lastPaymentError: payment.error_description ?? "The payment did not go through." })
        .where(and(eq(orders.id, order.id), inArray(orders.paymentStatus, ["unpaid", "pending", "expired"])));
      return { ok: true as const, duplicate: false, outcome: "failure_noted" };
    }
    if ((event === "refund.processed" || event === "refund.failed") && refund) {
      const outcome = await applyProviderRefund(tx, { id: refund.id, status: refund.status === "processed" ? "processed" : "failed" }, now);
      return { ok: true as const, duplicate: false, outcome };
    }
    return { ok: true as const, duplicate: false, outcome: "ignored" };
  });
}
