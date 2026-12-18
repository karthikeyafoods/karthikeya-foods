/**
 * Packing, dispatch and returns (sign-off: Pack and dispatch, Returns).
 *
 * - Packs come from released, in-date lots, earliest best-before first. The
 *   lots held for the order at checkout are used while they are still
 *   eligible; if one has since been held or has expired, the shortfall is
 *   picked from other eligible lots.
 * - Dispatch records the actual lots and quantities, the carrier or manual
 *   tracking number, the time and the staff member, and emails the customer.
 * - Returned food is reviewed by staff; only packs they choose to restock go
 *   back into stock. Refunds are separate and owner-approved.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { audit } from "../audit";
import type { Actor } from "../catalogue-store";
import { coupons, lots, orderLineLots, orderLines, orderReturns, orders, reservations, shipments, stockMovements } from "../db/schema";
import { Abort, fail, istDate, type Exec, type Failure } from "./common";
import { releaseReservations, reserveForOrder } from "./inventory";
import { queueMessage } from "./jobs";
import type { OrderRow } from "./orders";

export type Pick = { orderLineId: string; sku: string; lotId: string; lotCode: string; bestBefore: string; quantity: number; fromHold: boolean };
export type PackingPlan = { picks: Pick[]; short: Array<{ sku: string; missing: number }> };

// Main stock only (location null). Store shelves are counted per location in stores.ts.
const onHandSql = sql<number>`coalesce((select sum(m.quantity) from stock_movements m where m.lot_id = "lots"."id" and m.location_id is null), 0)::int`;
const reservedSql = sql<number>`coalesce((select sum(r.quantity) from reservations r where r.lot_id = "lots"."id" and r.status = 'live'), 0)::int`;

/** Which lots to pack this order from. Locks the lots when called inside dispatch. */
export async function packingPlan(db: Exec, order: OrderRow, now = new Date(), lock = false): Promise<PackingPlan> {
  const today = istDate(now);
  const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.sku));
  const variantIds = [...new Set(lines.flatMap((line) => (line.variantId ? [line.variantId] : [])))];
  if (variantIds.length === 0) return { picks: [], short: [] };

  const lotQuery = db
    .select({ id: lots.id, lotCode: lots.lotCode, variantId: lots.variantId, state: lots.state, bestBefore: lots.bestBefore, onHand: onHandSql, reserved: reservedSql })
    .from(lots)
    .where(inArray(lots.variantId, variantIds))
    .orderBy(asc(lots.bestBefore), asc(lots.lotCode));
  const lotRows = lock ? await lotQuery.for("update") : await lotQuery;
  const held = await db.select().from(reservations).where(and(eq(reservations.orderId, order.id), eq(reservations.status, "live")));
  const heldByLot = new Map<string, number>();
  for (const row of held) heldByLot.set(row.lotId, (heldByLot.get(row.lotId) ?? 0) + row.quantity);

  const eligible = (lot: (typeof lotRows)[number]) => lot.state === "released" && lot.bestBefore >= today;
  // What this order may still take from each lot: its own hold, plus stock nobody holds.
  const mine = new Map(lotRows.map((lot) => [lot.id, eligible(lot) ? (heldByLot.get(lot.id) ?? 0) : 0]));
  const free = new Map(lotRows.map((lot) => [lot.id, eligible(lot) ? Math.max(0, lot.onHand - lot.reserved) : 0]));

  const picks: Pick[] = [];
  const short: PackingPlan["short"] = [];
  for (const line of lines) {
    if (!line.variantId) continue;
    let needed = line.quantity;
    for (const source of ["hold", "free"] as const) {
      for (const lot of lotRows) {
        if (needed === 0) break;
        if (lot.variantId !== line.variantId) continue;
        const pool = source === "hold" ? mine : free;
        const take = Math.min(pool.get(lot.id) ?? 0, needed);
        if (take === 0) continue;
        pool.set(lot.id, (pool.get(lot.id) ?? 0) - take);
        needed -= take;
        const existing = picks.find((pick) => pick.orderLineId === line.id && pick.lotId === lot.id);
        if (existing) existing.quantity += take;
        else picks.push({ orderLineId: line.id, sku: line.sku, lotId: lot.id, lotCode: lot.lotCode, bestBefore: lot.bestBefore, quantity: take, fromHold: source === "hold" });
      }
    }
    if (needed > 0) short.push({ sku: line.sku, missing: needed });
  }
  return { picks, short };
}

async function lockOrder(tx: Exec, reference: string): Promise<OrderRow | null> {
  const [row] = await tx.select().from(orders).where(eq(orders.reference, reference.trim().toUpperCase())).for("update");
  return row ?? null;
}

const PAID_FOR_DISPATCH = ["paid", "invoiced"];

/** Why an order must not be packed or dispatched, or null when it may be. */
function fulfilmentBlocker(order: OrderRow): Failure | null {
  if (!PAID_FOR_DISPATCH.includes(order.paymentStatus)) return fail(409, "not_paid", "Pack and dispatch only paid orders (or approved trade invoices).");
  if (order.refundStatus === "full") return fail(409, "refunded", "This order has been fully refunded. Do not send it.");
  return null;
}

export async function startPacking(db: Exec, actor: Actor, reference: string): Promise<{ ok: true } | Failure> {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, reference);
    if (!order) return fail(404, "not_found", "No order with that number.");
    const blocked = fulfilmentBlocker(order);
    if (blocked) return blocked;
    if (order.fulfilmentStatus !== "unfulfilled") return fail(409, "wrong_state", `This order is already ${order.fulfilmentStatus}.`);
    await tx.update(orders).set({ fulfilmentStatus: "packing" }).where(eq(orders.id, order.id));
    await audit(tx, { actor, action: "order.packing", entityType: "order", entityId: order.reference });
    return { ok: true as const };
  });
}

/** Record dispatch against the lots actually packed. */
export async function dispatchOrder(
  db: Exec,
  actor: Actor,
  reference: string,
  input: { carrier?: unknown; trackingNumber?: unknown; trackingUrl?: unknown; courierCostPaise?: unknown; packagingCostPaise?: unknown },
  now = new Date(),
): Promise<{ ok: true; picks: Pick[] } | Failure> {
  const clean = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
  const carrier = clean(input.carrier, 80);
  const trackingNumber = clean(input.trackingNumber, 80);
  const trackingUrl = clean(input.trackingUrl, 500);
  if (!carrier && !trackingNumber) return fail(400, "invalid_fields", "Enter the carrier or a tracking number (or both).");
  if (trackingUrl && !/^https:\/\/[^\s]+$/.test(trackingUrl)) return fail(400, "invalid_fields", "The tracking link must start with https://.");
  const cost = (value: unknown) => (value === undefined || value === null || value === "" ? null : Number.isInteger(value) && (value as number) >= 0 ? (value as number) : Number.NaN);
  const courierCostPaise = cost(input.courierCostPaise);
  const packagingCostPaise = cost(input.packagingCostPaise);
  if (Number.isNaN(courierCostPaise) || Number.isNaN(packagingCostPaise)) return fail(400, "invalid_fields", "Courier and packing costs are whole paise, 0 or more.");

  try {
    return await db.transaction(async (tx) => {
      const order = await lockOrder(tx, reference);
      if (!order) throw new Abort(fail(404, "not_found", "No order with that number."));
      const blocked = fulfilmentBlocker(order);
      if (blocked) throw new Abort(blocked);
      if (!["unfulfilled", "packing"].includes(order.fulfilmentStatus)) throw new Abort(fail(409, "wrong_state", `This order is already ${order.fulfilmentStatus}.`));
      if (order.fulfilmentSource !== "dispatch") throw new Abort(fail(409, "not_dispatched_by_us", "This sale was not fulfilled from our dispatch."));
      const plan = await packingPlan(tx, order, now, true);
      if (plan.short.length > 0) {
        throw new Abort(fail(409, "not_enough_stock", "Not enough released, in-date stock to pack this order. Release another lot first.", { short: plan.short }));
      }
      for (const pick of plan.picks) {
        await tx.insert(stockMovements).values({ lotId: pick.lotId, kind: "dispatch", quantity: -pick.quantity, orderId: order.id, actorStaffId: actor.id, at: now });
        await tx.insert(orderLineLots).values({ orderLineId: pick.orderLineId, lotId: pick.lotId, quantity: pick.quantity });
      }
      await tx.update(reservations).set({ status: "consumed" }).where(and(eq(reservations.orderId, order.id), eq(reservations.status, "live")));
      await tx.insert(shipments).values({ orderId: order.id, carrier, trackingNumber, trackingUrl, dispatchedAt: now, dispatchedBy: actor.id, courierCostPaise, packagingCostPaise });
      await tx.update(orders).set({ fulfilmentStatus: "dispatched" }).where(eq(orders.id, order.id));
      await audit(tx, {
        actor,
        action: "order.dispatched",
        entityType: "order",
        entityId: order.reference,
        after: { carrier, trackingNumber, lots: plan.picks.map((pick) => ({ lot: pick.lotCode, sku: pick.sku, quantity: pick.quantity })) },
      });
      if (order.contactEmail) {
        await queueMessage(
          tx,
          {
            channel: "email",
            destination: order.contactEmail,
            template: "order_dispatched",
            orderId: order.id,
            summary: `Order ${order.reference} dispatched${carrier ? ` with ${carrier}` : ""}${trackingNumber ? `, tracking ${trackingNumber}` : ""}.`,
          },
          `dispatched:${order.id}`,
          now,
        );
      }
      return { ok: true as const, picks: plan.picks };
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure;
    throw error;
  }
}

export async function markDelivered(db: Exec, actor: Actor, reference: string): Promise<{ ok: true } | Failure> {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, reference);
    if (!order) return fail(404, "not_found", "No order with that number.");
    if (order.fulfilmentStatus !== "dispatched") return fail(409, "wrong_state", "Only dispatched orders can be marked delivered.");
    await tx.update(orders).set({ fulfilmentStatus: "delivered" }).where(eq(orders.id, order.id));
    await audit(tx, { actor, action: "order.delivered", entityType: "order", entityId: order.reference });
    return { ok: true as const };
  });
}

/**
 * Staff have looked at returned packs. Restocked packs go back into their
 * lot (only if it is still released and in date); discarded ones do not.
 */
export async function recordReturn(
  db: Exec,
  actor: Actor,
  reference: string,
  input: { items?: unknown; note?: unknown },
  now = new Date(),
): Promise<{ ok: true } | Failure> {
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (!note) return fail(400, "reason_required", "Describe the condition of the returned packs.");
  if (!Array.isArray(input.items) || input.items.length === 0) return fail(400, "invalid_fields", "List the returned packs by lot.");
  const items: Array<{ lotCode: string; quantity: number; decision: "restock" | "discard" }> = [];
  for (const raw of input.items) {
    const item = (raw ?? {}) as Record<string, unknown>;
    if (typeof item.lotCode !== "string" || !Number.isInteger(item.quantity) || (item.quantity as number) < 1 || (item.decision !== "restock" && item.decision !== "discard")) {
      return fail(400, "invalid_fields", "Each returned item needs a lot code, a quantity and restock or discard.");
    }
    items.push({ lotCode: item.lotCode.trim().toUpperCase(), quantity: item.quantity as number, decision: item.decision });
  }
  try {
    return await db.transaction(async (tx) => {
      const order = await lockOrder(tx, reference);
      if (!order) throw new Abort(fail(404, "not_found", "No order with that number."));
      if (!["dispatched", "delivered", "returned"].includes(order.fulfilmentStatus)) throw new Abort(fail(409, "wrong_state", "Only dispatched orders can have returns."));
      const sent = await tx
        .select({ lotId: orderLineLots.lotId, lotCode: lots.lotCode, state: lots.state, bestBefore: lots.bestBefore, quantity: orderLineLots.quantity })
        .from(orderLineLots)
        .innerJoin(orderLines, eq(orderLines.id, orderLineLots.orderLineId))
        .innerJoin(lots, eq(lots.id, orderLineLots.lotId))
        .where(eq(orderLines.orderId, order.id));
      const before = await tx.select().from(orderReturns).where(eq(orderReturns.orderId, order.id));
      const returnedByLot = new Map<string, number>();
      for (const row of before) returnedByLot.set(row.lotId, (returnedByLot.get(row.lotId) ?? 0) + row.quantity);
      for (const item of items) {
        const lotRows = sent.filter((row) => row.lotCode === item.lotCode);
        if (lotRows.length === 0) throw new Abort(fail(422, "wrong_lot", `Lot ${item.lotCode} was not sent in this order.`));
        const dispatched = lotRows.reduce((sum, row) => sum + row.quantity, 0);
        const returned = returnedByLot.get(lotRows[0].lotId) ?? 0;
        if (item.quantity > dispatched - returned) throw new Abort(fail(422, "too_many", `Only ${dispatched - returned} packs from lot ${item.lotCode} can still come back.`));
        if (item.decision === "restock" && (lotRows[0].state !== "released" || lotRows[0].bestBefore < istDate(now))) {
          throw new Abort(fail(422, "cannot_restock", `Lot ${item.lotCode} is not released or is past best-before, so its packs cannot go back on sale.`));
        }
        returnedByLot.set(lotRows[0].lotId, returned + item.quantity);
        await tx.insert(orderReturns).values({ orderId: order.id, lotId: lotRows[0].lotId, quantity: item.quantity, decision: item.decision, note, reviewedBy: actor.id, reviewedAt: now });
        if (item.decision === "restock") {
          await tx.insert(stockMovements).values({ lotId: lotRows[0].lotId, kind: "return_restock", quantity: item.quantity, reason: note, orderId: order.id, actorStaffId: actor.id, at: now });
        }
      }
      await tx.update(orders).set({ fulfilmentStatus: "returned" }).where(eq(orders.id, order.id));
      await audit(tx, { actor, action: "order.return_reviewed", entityType: "order", entityId: order.reference, reason: note, after: { items } });
      return { ok: true as const };
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure;
    throw error;
  }
}

/**
 * Owner decision on an order in late-capture review: keep it (the stock is
 * held again) or leave it for a refund. Needs a note.
 */
export async function resolveReview(db: Exec, actor: Actor, reference: string, input: { note?: unknown }, now = new Date()): Promise<{ ok: true } | Failure> {
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (!note) return fail(400, "reason_required", "Add a note for the record.");
  try {
    return await db.transaction(async (tx) => {
      const order = await lockOrder(tx, reference);
      if (!order) throw new Abort(fail(404, "not_found", "No order with that number."));
      if (order.paymentStatus !== "late_capture_review") throw new Abort(fail(409, "wrong_state", "This order is not waiting for review."));
      if (order.fulfilmentStatus === "cancelled") throw new Abort(fail(409, "cancelled", "This order was cancelled before it was paid. Refund the payment instead."));
      if (order.refundStatus !== "none") throw new Abort(fail(409, "refunded", "This order already has a refund. Keeping it is not possible here."));
      const live = await tx.select().from(reservations).where(and(eq(reservations.orderId, order.id), eq(reservations.status, "live")));
      if (live.length === 0) {
        const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id));
        const held = await reserveForOrder(tx, order.id, lines.flatMap((line) => (line.variantId ? [{ variantId: line.variantId, quantity: line.quantity }] : [])), new Date(now.getTime() + 365 * 86_400_000), now);
        if (!held.ok) throw new Abort(fail(409, "not_enough_stock", "There is still not enough stock for this order. Release a lot, or refund the customer."));
      }
      await tx.update(orders).set({ paymentStatus: "paid", reviewReason: null }).where(eq(orders.id, order.id));
      await audit(tx, { actor, action: "order.review_accepted", entityType: "order", entityId: order.reference, reason: note, before: { reviewReason: order.reviewReason } });
      if (order.contactEmail) {
        await queueMessage(tx, { channel: "email", destination: order.contactEmail, template: "order_confirmed", orderId: order.id, summary: `Order ${order.reference} confirmed.` }, `order-confirmed:${order.id}`, now);
      }
      return { ok: true as const };
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure;
    throw error;
  }
}

/** Cancel an order nobody has paid for. Its held stock is released. */
export async function cancelUnpaidOrder(db: Exec, actor: Actor, reference: string, input: { reason?: unknown }): Promise<{ ok: true } | Failure> {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) return fail(400, "reason_required", "Say why the order is cancelled.");
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, reference);
    if (!order) return fail(404, "not_found", "No order with that number.");
    if (!["unpaid", "pending", "expired", "failed"].includes(order.paymentStatus) || order.fulfilmentStatus !== "unfulfilled") {
      return fail(409, "wrong_state", "Only unpaid, unpacked orders can be cancelled here. Paid orders are refunded.");
    }
    await releaseReservations(tx, order.id);
    await tx.update(orders).set({ fulfilmentStatus: "cancelled", holdExpiresAt: null }).where(eq(orders.id, order.id));
    if (order.couponCode && order.paymentStatus !== "expired") {
      await tx.update(coupons).set({ usedCount: sql`greatest(${coupons.usedCount} - 1, 0)` }).where(eq(coupons.code, order.couponCode));
    }
    await audit(tx, { actor, action: "order.cancelled", entityType: "order", entityId: order.reference, reason });
    return { ok: true as const };
  });
}
