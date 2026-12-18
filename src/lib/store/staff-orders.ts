/**
 * Staff order search and timeline (sign-off: Inventory and orders — search by
 * reference, channel, customer or SKU; open the payment, shipment, lot and
 * refund timeline).
 */
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import {
  auditEvents,
  financeEvents,
  lots,
  notifications,
  orderLineLots,
  orderLines,
  orderReturns,
  orders,
  paymentEvents,
  refunds,
  reservations,
  salesChannel,
  shipments,
  staffUsers,
} from "../db/schema";
import type { Exec } from "./common";
import { packingPlan } from "./fulfilment";

export type OrderSearch = { q?: string | null; channel?: string | null; sku?: string | null; queue?: string | null };

/** Null means central access. An empty assignment must return no rows. */
function orderScope(ids?: string[] | null) {
  return ids == null ? undefined : inArray(orders.locationId, ids);
}

/** Work queues shown on the staff home page and as order filters. */
export const QUEUES = {
  to_pack: { label: "To pack", where: () => and(inArray(orders.paymentStatus, ["paid", "invoiced"]), inArray(orders.fulfilmentStatus, ["unfulfilled", "packing"]), eq(orders.fulfilmentSource, "dispatch")) },
  review: { label: "Payment review", where: () => eq(orders.paymentStatus, "late_capture_review") },
  awaiting_payment: { label: "Awaiting payment", where: () => and(inArray(orders.paymentStatus, ["unpaid", "pending"]), eq(orders.fulfilmentStatus, "unfulfilled")) },
  dispatched: { label: "Dispatched", where: () => eq(orders.fulfilmentStatus, "dispatched") },
} as const;
export type Queue = keyof typeof QUEUES;

export async function searchOrders(db: Exec, search: OrderSearch, limit = 100, locations?: string[] | null) {
  const filters: SQL[] = [];
  const scope = orderScope(locations);
  if (scope) filters.push(scope);
  const q = search.q?.trim();
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (char) => `\\${char}`)}%`;
    filters.push(
      or(
        ilike(orders.reference, like),
        ilike(orders.externalOrderId, like),
        ilike(orders.contactName, like),
        ilike(orders.contactEmail, like),
        ilike(orders.contactPhone, like),
        ilike(orders.shipPin, like),
      )!,
    );
  }
  if (search.channel && (salesChannel.enumValues as readonly string[]).includes(search.channel)) {
    filters.push(eq(orders.channel, search.channel as (typeof salesChannel.enumValues)[number]));
  }
  if (search.sku?.trim()) {
    filters.push(sql`exists (select 1 from order_lines l where l.order_id = ${orders.id} and l.sku = ${search.sku.trim().toUpperCase()})`);
  }
  if (search.queue && search.queue in QUEUES) filters.push(QUEUES[search.queue as Queue].where()!);
  const rows = await db
    .select()
    .from(orders)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(orders.createdAt))
    .limit(limit);
  return rows.map((order) => ({
    reference: order.reference,
    channel: order.channel,
    externalOrderId: order.externalOrderId,
    placedAt: order.createdAt.toISOString(),
    saleDate: order.saleDate,
    contactName: order.contactName,
    shipPin: order.shipPin,
    paymentStatus: order.paymentStatus,
    fulfilmentStatus: order.fulfilmentStatus,
    refundStatus: order.refundStatus,
    grandTotalPaise: order.grandTotalPaise,
  }));
}

export async function queueCounts(db: Exec, locations?: string[] | null) {
  const out: Record<Queue, number> = { to_pack: 0, review: 0, awaiting_payment: 0, dispatched: 0 };
  for (const queue of Object.keys(QUEUES) as Queue[]) {
    const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(orders).where(and(QUEUES[queue].where(), orderScope(locations)));
    out[queue] = count;
  }
  return out;
}

type Event = { at: string; kind: string; title: string; detail?: string; actor?: string | null };

/** Everything that happened to one order, oldest first, plus what packing would pick now. */
export async function staffOrderDetail(db: Exec, reference: string, now = new Date(), locations?: string[] | null) {
  const [order] = await db.select().from(orders).where(and(eq(orders.reference, reference.trim().toUpperCase()), orderScope(locations))).limit(1);
  if (!order) return null;
  const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.sku));
  const lineIds = lines.map((line) => line.id);
  const sentLots = lineIds.length
    ? await db
        .select({ orderLineId: orderLineLots.orderLineId, lotCode: lots.lotCode, bestBefore: lots.bestBefore, quantity: orderLineLots.quantity })
        .from(orderLineLots)
        .innerJoin(lots, eq(lots.id, orderLineLots.lotId))
        .where(inArray(orderLineLots.orderLineId, lineIds))
    : [];
  const holds = await db
    .select({ lotCode: lots.lotCode, quantity: reservations.quantity, status: reservations.status, expiresAt: reservations.expiresAt, createdAt: reservations.createdAt })
    .from(reservations)
    .innerJoin(lots, eq(lots.id, reservations.lotId))
    .where(eq(reservations.orderId, order.id));
  const payments = await db.select().from(paymentEvents).where(eq(paymentEvents.orderId, order.id));
  const ledger = await db.select().from(financeEvents).where(eq(financeEvents.orderId, order.id));
  const shipped = await db
    .select({ shipment: shipments, by: staffUsers.name })
    .from(shipments)
    .innerJoin(staffUsers, eq(staffUsers.id, shipments.dispatchedBy))
    .where(eq(shipments.orderId, order.id));
  const refundRows = await db.select({ refund: refunds, by: staffUsers.name }).from(refunds).innerJoin(staffUsers, eq(staffUsers.id, refunds.approvedBy)).where(eq(refunds.orderId, order.id));
  const returned = await db
    .select({ row: orderReturns, lotCode: lots.lotCode, by: staffUsers.name })
    .from(orderReturns)
    .innerJoin(lots, eq(lots.id, orderReturns.lotId))
    .innerJoin(staffUsers, eq(staffUsers.id, orderReturns.reviewedBy))
    .where(eq(orderReturns.orderId, order.id));
  const messages = await db.select().from(notifications).where(eq(notifications.orderId, order.id));
  const audits = await db
    .select({ event: auditEvents, by: staffUsers.name })
    .from(auditEvents)
    .leftJoin(staffUsers, eq(staffUsers.id, auditEvents.actorStaffId))
    .where(and(eq(auditEvents.entityType, "order"), eq(auditEvents.entityId, order.reference)));

  const events: Event[] = [
    { at: order.createdAt.toISOString(), kind: "order", title: `Order placed (${order.channel})`, detail: order.externalOrderId ? `Channel order ${order.externalOrderId}` : undefined },
    ...holds.map((hold) => ({ at: hold.createdAt.toISOString(), kind: "stock", title: `Held ${hold.quantity} from lot ${hold.lotCode}`, detail: `Now ${hold.status}` })),
    ...payments.map((event) => ({ at: event.receivedAt.toISOString(), kind: "payment", title: `Provider event: ${event.kind}`, detail: `${event.amountPaise} paise ${event.currency}` })),
    ...ledger.map((event) => ({ at: event.createdAt.toISOString(), kind: "finance", title: `Ledger: ${event.kind}`, detail: `${event.amountPaise} paise, ${event.reference}` })),
    ...shipped.map(({ shipment, by }) => ({
      at: shipment.dispatchedAt.toISOString(),
      kind: "shipment",
      title: "Dispatched",
      detail: [shipment.carrier, shipment.trackingNumber].filter(Boolean).join(" · "),
      actor: by,
    })),
    ...refundRows.map(({ refund, by }) => ({
      at: refund.createdAt.toISOString(),
      kind: "refund",
      title: `Refund ${refund.state}`,
      detail: `${refund.merchandisePaise + refund.taxPaise + refund.shippingPaise} paise: ${refund.reason}`,
      actor: by,
    })),
    ...returned.map(({ row, lotCode, by }) => ({ at: row.reviewedAt.toISOString(), kind: "return", title: `Return: ${row.quantity} from ${lotCode} ${row.decision === "restock" ? "restocked" : "discarded"}`, detail: row.note, actor: by })),
    ...messages.map((message) => ({ at: message.sentAt.toISOString(), kind: "message", title: `Sent ${message.template.replace(/_/g, " ")}`, detail: message.summary })),
    ...audits.map(({ event, by }) => ({ at: event.at.toISOString(), kind: "staff", title: event.action.replace(/^order\./, "").replace(/_/g, " "), detail: event.reason ?? undefined, actor: by })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const canPack = ["paid", "invoiced"].includes(order.paymentStatus) && ["unfulfilled", "packing"].includes(order.fulfilmentStatus) && order.fulfilmentSource === "dispatch";
  return {
    order,
    lines: lines.map((line) => ({ ...line, lots: sentLots.filter((lot) => lot.orderLineId === line.id) })),
    refunds: refundRows.map(({ refund }) => refund),
    parcels: shipped.map(({ shipment }) => ({ carrier: shipment.carrier, trackingNumber: shipment.trackingNumber, courierCostPaise: shipment.courierCostPaise, packagingCostPaise: shipment.packagingCostPaise })),
    plan: canPack ? await packingPlan(db, order, now) : null,
    events,
  };
}
