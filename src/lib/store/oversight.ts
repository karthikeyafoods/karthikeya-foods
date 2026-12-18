/**
 * Read-only views for oversight: the audit log, customers and the messages
 * sent to them. Nothing here changes data.
 */
import { and, desc, eq, gte, ilike, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { auditEvents, customers, locations, notifications, orders, staffUsers } from "../db/schema";
import type { Exec } from "./common";

const PAGE = 50;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const like = (text: string) => `%${text.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;

/** IST calendar day → the UTC instant it starts. */
const istStart = (day: string) => new Date(`${day}T00:00:00+05:30`);
const nextDay = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
};

export type AuditFilters = { q?: string | null; action?: string | null; entityType?: string | null; actor?: string | null; location?: string | null; from?: string | null; to?: string | null; page?: number };

/** Search the audit log, newest first, 50 a page. */
export async function searchAudit(db: Exec, filters: AuditFilters) {
  const where: SQL[] = [];
  const q = filters.q?.trim();
  if (q) where.push(or(ilike(auditEvents.action, like(q)), ilike(auditEvents.entityId, like(q)), ilike(auditEvents.entityType, like(q)), ilike(auditEvents.reason, like(q)))!);
  if (filters.action?.trim()) where.push(ilike(auditEvents.action, `${filters.action.trim().replace(/[\\%_]/g, "\\$&")}%`));
  if (filters.entityType?.trim()) where.push(eq(auditEvents.entityType, filters.entityType.trim()));
  if (filters.actor?.trim()) {
    const people = await db
      .select({ id: staffUsers.id })
      .from(staffUsers)
      .where(or(ilike(staffUsers.email, like(filters.actor.trim())), ilike(staffUsers.name, like(filters.actor.trim()))));
    if (!people.length) return { page: 1, pages: 0, total: 0, events: [] };
    where.push(inArray(auditEvents.actorStaffId, people.map((person) => person.id)));
  }
  if (filters.location?.trim()) {
    const [place] = await db.select({ id: locations.id }).from(locations).where(eq(locations.code, filters.location.trim().toUpperCase())).limit(1);
    if (!place) return { page: 1, pages: 0, total: 0, events: [] };
    where.push(eq(auditEvents.locationId, place.id));
  }
  if (filters.from && DATE_RE.test(filters.from)) where.push(gte(auditEvents.at, istStart(filters.from)));
  if (filters.to && DATE_RE.test(filters.to)) where.push(lt(auditEvents.at, istStart(nextDay(filters.to))));
  const condition = where.length ? and(...where) : undefined;
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(auditEvents).where(condition);
  const pages = Math.ceil(total / PAGE);
  const page = Math.min(Math.max(1, Math.floor(filters.page ?? 1)), Math.max(pages, 1));
  const rows = await db
    .select({
      id: auditEvents.id,
      at: auditEvents.at,
      action: auditEvents.action,
      entityType: auditEvents.entityType,
      entityId: auditEvents.entityId,
      reason: auditEvents.reason,
      before: auditEvents.before,
      after: auditEvents.after,
      actorRoleKey: auditEvents.actorRoleKey,
      actorName: staffUsers.name,
      actorEmail: staffUsers.email,
      location: locations.name,
    })
    .from(auditEvents)
    .leftJoin(staffUsers, eq(staffUsers.id, auditEvents.actorStaffId))
    .leftJoin(locations, eq(locations.id, auditEvents.locationId))
    .where(condition)
    .orderBy(desc(auditEvents.at), desc(auditEvents.id))
    .limit(PAGE)
    .offset((page - 1) * PAGE);
  return { page, pages, total, events: rows };
}

/** Customers with how many paid orders they have and what they spent, 50 a page. */
export async function listCustomers(db: Exec, filters: { q?: string | null; page?: number }, locations?: string[] | null) {
  const q = filters.q?.trim();
  const scope = locations == null ? undefined : inArray(orders.locationId, locations);
  const eligible = scope ? inArray(customers.id, db.select({ id: orders.customerId }).from(orders).where(scope)) : undefined;
  const condition = and(eligible, q ? or(ilike(customers.name, like(q)), ilike(customers.email, like(q)), ilike(customers.phone, like(q.replace(/\D/g, "") || q))) : undefined);
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(customers).where(condition);
  const pages = Math.ceil(total / PAGE);
  const page = Math.min(Math.max(1, Math.floor(filters.page ?? 1)), Math.max(pages, 1));
  const rows = await db
    .select({
      id: customers.id,
      name: customers.name,
      email: customers.email,
      phone: customers.phone,
      createdAt: customers.createdAt,
      paidOrders: sql<number>`count(${orders.id}) filter (where ${orders.paymentStatus} = 'paid')::int`,
      spentPaise: sql<number>`coalesce(sum(${orders.grandTotalPaise}) filter (where ${orders.paymentStatus} = 'paid'), 0)::int`,
      lastOrderAt: sql<string | null>`max(${orders.createdAt})`,
    })
    .from(customers)
    .leftJoin(orders, and(eq(orders.customerId, customers.id), scope))
    .where(condition)
    .groupBy(customers.id)
    .orderBy(desc(customers.createdAt))
    .limit(PAGE)
    .offset((page - 1) * PAGE);
  return { page, pages, total, customers: rows };
}

/** "someone@example.com" → "so•••@example.com"; "+919876543210" → "•••3210". */
export function maskDestination(destination: string): string {
  const at = destination.indexOf("@");
  if (at > 0) return `${destination.slice(0, Math.min(2, at))}•••${destination.slice(at)}`;
  return `•••${destination.slice(-4)}`;
}

/** Recent messages sent to customers, with the address masked. Summaries never hold one-time codes. */
export async function listNotifications(db: Exec, limit = 100) {
  const rows = await db
    .select({ id: notifications.id, channel: notifications.channel, destination: notifications.destination, template: notifications.template, summary: notifications.summary, provider: notifications.provider, sentAt: notifications.sentAt, order: orders.reference })
    .from(notifications)
    .leftJoin(orders, eq(orders.id, notifications.orderId))
    .orderBy(desc(notifications.sentAt))
    .limit(limit);
  return rows.map((row) => ({ ...row, destination: maskDestination(row.destination) }));
}
