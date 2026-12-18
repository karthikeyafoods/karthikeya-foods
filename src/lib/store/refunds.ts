/**
 * Refunds (sign-off: Refunds). Owner-approved, with a reason and a stable
 * operation id: replaying the same id returns the original refund and never
 * pays twice. Amounts are split into merchandise (excluding tax), tax and
 * delivery, and cannot exceed what is left on the order. The money goes back
 * through the payment provider; the ledger records it when the provider
 * confirms it.
 */
import { and, eq, isNull, lt, ne, or } from "drizzle-orm";
import { audit } from "../audit";
import type { Actor } from "../catalogue-store";
import type { Db } from "../db";
import { financeEvents, orders, refunds } from "../db/schema";
import { Abort, fail, isUniqueViolation, istDate, type Exec, type Failure } from "./common";
import { gateway, GatewayError } from "./gateway";
import { releaseReservations } from "./inventory";
import { queueMessage } from "./jobs";

/** How long one request may hold a refund while sending it before another may try (after checking the provider). */
export const REFUND_CLAIM_MS = 5 * 60_000;
import { formatInr } from "../money";

type RefundRow = typeof refunds.$inferSelect;

const totalOf = (refund: Pick<RefundRow, "merchandisePaise" | "taxPaise" | "shippingPaise">) => refund.merchandisePaise + refund.taxPaise + refund.shippingPaise;

function publicRefund(refund: RefundRow) {
  return {
    operationId: refund.operationId,
    merchandisePaise: refund.merchandisePaise,
    taxPaise: refund.taxPaise,
    shippingPaise: refund.shippingPaise,
    totalPaise: totalOf(refund),
    reason: refund.reason,
    state: refund.state,
    providerRefundId: refund.providerRefundId,
    createdAt: refund.createdAt.toISOString(),
    completedAt: refund.completedAt?.toISOString() ?? null,
  };
}

async function updateRefundStatus(tx: Exec, orderId: string): Promise<void> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId));
  const rows = await tx.select().from(refunds).where(and(eq(refunds.orderId, orderId), ne(refunds.state, "failed")));
  const refunded = rows.reduce((sum, row) => sum + totalOf(row), 0);
  await tx
    .update(orders)
    .set({ refundStatus: refunded === 0 ? "none" : refunded >= order.grandTotalPaise ? "full" : "partial" })
    .where(eq(orders.id, orderId));
}

/** The provider says a refund finished (or failed). Records it in the ledger once. */
export async function applyProviderRefund(tx: Exec, providerRefund: { id: string; status: "pending" | "processed" | "failed" }, now = new Date()): Promise<string> {
  const [refund] = await tx.select().from(refunds).where(eq(refunds.providerRefundId, providerRefund.id)).for("update");
  if (!refund) return "unknown_refund";
  if (refund.state === "completed" || refund.state === "failed" || providerRefund.status === "pending") return "no_change";
  if (providerRefund.status === "failed") {
    await tx.update(refunds).set({ state: "failed" }).where(eq(refunds.id, refund.id));
    await updateRefundStatus(tx, refund.orderId);
    return "failed";
  }
  await tx.update(refunds).set({ state: "completed", completedAt: now }).where(eq(refunds.id, refund.id));
  const [order] = await tx.select().from(orders).where(eq(orders.id, refund.orderId));
  await tx
    .insert(financeEvents)
    .values({
      kind: "refund",
      reference: `refund:${providerRefund.id}`,
      effectiveDate: istDate(now),
      amountPaise: -totalOf(refund),
      orderId: refund.orderId,
      channel: order.channel,
      memo: `Refund on ${order.reference}`,
      actorStaffId: refund.approvedBy,
      reason: refund.reason,
    })
    .onConflictDoNothing({ target: financeEvents.reference });
  if (order.contactEmail) {
    await queueMessage(
      tx,
      { channel: "email", destination: order.contactEmail, template: "refund_completed", orderId: order.id, summary: `Refund of ${formatInr(totalOf(refund))} on order ${order.reference} sent to your original payment method.` },
      `refund-done:${refund.id}`,
      now,
    );
  }
  return "completed";
}

async function submit(db: Db, refund: RefundRow, paymentId: string, now: Date): Promise<RefundRow | Failure> {
  const gw = gateway();
  if (!gw) return fail(503, "payments_unavailable", "No payment provider is configured.");
  try {
    const existing = await gw.findRefund(paymentId, refund.operationId);
    const result = existing ?? (await gw.refund({ paymentId, amountPaise: totalOf(refund), operationId: refund.operationId }));
    return db.transaction(async (tx) => {
      await tx.update(refunds).set({ state: "submitted", providerRefundId: result.id }).where(eq(refunds.id, refund.id));
      if (result.status !== "pending") await applyProviderRefund(tx, { id: result.id, status: result.status }, now);
      const [fresh] = await tx.select().from(refunds).where(eq(refunds.id, refund.id));
      return fresh;
    });
  } catch (error) {
    if (!(error instanceof GatewayError)) throw error;
    return fail(502, "gateway_unavailable", "The payment provider could not be reached. Nothing was sent twice. Try again in a few minutes with the same operation id: we check with the provider first.");
  }
}

export async function createRefund(
  db: Db,
  actor: Actor,
  input: { reference?: unknown; operationId?: unknown; merchandisePaise?: unknown; taxPaise?: unknown; shippingPaise?: unknown; reason?: unknown },
  now = new Date(),
): Promise<{ ok: true; status: 200 | 201; replayed: boolean; refund: ReturnType<typeof publicRefund> } | Failure> {
  const operationId = typeof input.operationId === "string" ? input.operationId.trim() : "";
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  const amounts = { merchandisePaise: input.merchandisePaise ?? 0, taxPaise: input.taxPaise ?? 0, shippingPaise: input.shippingPaise ?? 0 };
  if (typeof input.reference !== "string" || operationId.length < 8 || operationId.length > 80 || !reason) {
    return fail(400, "invalid_fields", "A refund needs the order number, a stable operation id (8–80 characters) and a reason.");
  }
  if (Object.values(amounts).some((value) => !Number.isInteger(value) || (value as number) < 0)) {
    return fail(400, "invalid_fields", "Refund amounts must be whole paise, 0 or more.");
  }
  const wanted = amounts as { merchandisePaise: number; taxPaise: number; shippingPaise: number };
  if (totalOf(wanted) === 0) return fail(400, "invalid_fields", "The refund total must be more than zero.");

  const [previous] = await db.select().from(refunds).where(eq(refunds.operationId, operationId));
  let row: RefundRow;
  let replayed = false;
  if (previous) {
    const [order] = await db.select().from(orders).where(eq(orders.id, previous.orderId));
    const same = order.reference === input.reference.trim().toUpperCase() && previous.merchandisePaise === wanted.merchandisePaise && previous.taxPaise === wanted.taxPaise && previous.shippingPaise === wanted.shippingPaise;
    if (!same) return fail(409, "idempotency_conflict", "This operation id was already used for a different refund.");
    row = previous;
    replayed = true;
  } else {
    try {
      row = await db.transaction(async (tx) => {
        const [order] = await tx.select().from(orders).where(eq(orders.reference, (input.reference as string).trim().toUpperCase())).for("update");
        if (!order) throw new Abort(fail(404, "not_found", "No order with that number."));
        if (!["paid", "late_capture_review"].includes(order.paymentStatus) || !order.providerPaymentId) {
          throw new Abort(fail(409, "not_refundable", "Only orders paid online can be refunded here."));
        }
        const prior = await tx.select().from(refunds).where(and(eq(refunds.orderId, order.id), ne(refunds.state, "failed")));
        const used = (key: keyof typeof wanted) => prior.reduce((sum, refund) => sum + refund[key], 0);
        const merchandiseNet = order.merchandiseGrossPaise - order.discountPaise - order.taxPaise;
        const left = {
          merchandisePaise: merchandiseNet - used("merchandisePaise"),
          taxPaise: order.taxPaise - used("taxPaise"),
          shippingPaise: order.shippingPaise - used("shippingPaise"),
        };
        if (wanted.merchandisePaise > left.merchandisePaise || wanted.taxPaise > left.taxPaise || wanted.shippingPaise > left.shippingPaise) {
          throw new Abort(fail(422, "exceeds_balance", "The refund is larger than what is left on the order.", { left }));
        }
        const [created] = await tx
          .insert(refunds)
          .values({ operationId, orderId: order.id, ...wanted, reason, approvedBy: actor.id, createdAt: now })
          .returning();
        await updateRefundStatus(tx, order.id);
        // A fully refunded order that has not left is cancelled, and its held stock goes back on sale.
        const [after] = await tx.select().from(orders).where(eq(orders.id, order.id));
        if (after.refundStatus === "full" && ["unfulfilled", "packing"].includes(after.fulfilmentStatus)) {
          await releaseReservations(tx, order.id);
          await tx.update(orders).set({ fulfilmentStatus: "cancelled", holdExpiresAt: null }).where(eq(orders.id, order.id));
          await audit(tx, { actor, action: "order.cancelled", entityType: "order", entityId: order.reference, reason: `Fully refunded: ${reason}` });
        }
        await audit(tx, { actor, action: "refund.approved", entityType: "order", entityId: order.reference, reason, after: { operationId, ...wanted } });
        return created;
      });
    } catch (error) {
      if (error instanceof Abort) return error.failure;
      if (isUniqueViolation(error)) return createRefund(db, actor, input, now);
      throw error;
    }
  }

  if (row.state === "requested") {
    // Only one request sends a refund to the provider. Another arriving while
    // it is in flight gets the refund back as "requested" and sends nothing.
    const [claimed] = await db
      .update(refunds)
      .set({ submitClaimedAt: now })
      .where(and(eq(refunds.id, row.id), eq(refunds.state, "requested"), or(isNull(refunds.submitClaimedAt), lt(refunds.submitClaimedAt, new Date(now.getTime() - REFUND_CLAIM_MS)))))
      .returning();
    if (claimed) {
      const [order] = await db.select().from(orders).where(eq(orders.id, row.orderId));
      const submitted = await submit(db, claimed, order.providerPaymentId!, now);
      if ("ok" in submitted) return submitted;
      row = submitted;
    } else {
      [row] = await db.select().from(refunds).where(eq(refunds.id, row.id));
      replayed = true;
    }
  }
  return { ok: true, status: replayed ? 200 : 201, replayed, refund: publicRefund(row) };
}

export async function refundsForOrder(db: Exec, orderId: string) {
  return (await db.select().from(refunds).where(eq(refunds.orderId, orderId))).map(publicRefund);
}
