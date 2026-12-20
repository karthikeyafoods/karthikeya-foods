/**
 * Stock (sign-off: Inventory). On-hand for a lot is the sum of its movements.
 * A customer can buy only from released lots that are within best-before
 * (by the India date). Units held for an unpaid order stay held until the
 * hold-expiry worker releases them after checking the payment provider.
 * Lots are picked earliest best-before first.
 */
import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import { audit } from "../audit";
import type { Actor } from "../catalogue-store";
import { lots, orders, reservations, staffUsers, stockMovements, variants } from "../db/schema";
import { fail, isCalendarDate, isUniqueViolation, istDate, lotDateProblem, type Exec, type Failure } from "./common";
import { lotTotal } from "./stores";

// Main stock only (location null). Store shelves are counted per location in stores.ts.
const onHandSql = sql<number>`coalesce((select sum(m.quantity) from stock_movements m where m.lot_id = "lots"."id" and m.location_id is null), 0)::int`;
const reservedSql = sql<number>`coalesce((select sum(r.quantity) from reservations r where r.lot_id = "lots"."id" and r.status = 'live'), 0)::int`;

type EligibleLot = { id: string; lotCode: string; variantId: string; bestBefore: string; free: number };

/** Released, in-date lots for the given packs, earliest best-before first. Locks them when `lock`. */
async function eligibleLots(db: Exec, variantIds: string[], today: string, lock: boolean): Promise<EligibleLot[]> {
  if (variantIds.length === 0) return [];
  const query = db
    .select({ id: lots.id, lotCode: lots.lotCode, variantId: lots.variantId, bestBefore: lots.bestBefore, onHand: onHandSql, reserved: reservedSql })
    .from(lots)
    .where(and(inArray(lots.variantId, variantIds), eq(lots.state, "released"), gte(lots.bestBefore, today)))
    .orderBy(asc(lots.bestBefore), asc(lots.lotCode));
  const rows = lock ? await query.for("update") : await query;
  return rows.map((row) => ({ id: row.id, lotCode: row.lotCode, variantId: row.variantId, bestBefore: row.bestBefore, free: Math.max(0, row.onHand - row.reserved) }));
}

/** Units a customer could buy now, per variant id. */
export async function availableUnits(db: Exec, variantIds: string[], now = new Date()): Promise<Map<string, number>> {
  const out = new Map(variantIds.map((id) => [id, 0]));
  for (const lot of await eligibleLots(db, variantIds, istDate(now), false)) {
    out.set(lot.variantId, (out.get(lot.variantId) ?? 0) + lot.free);
  }
  return out;
}

/**
 * Hold stock for an order inside the caller's transaction. Lot rows are
 * locked first, so two checkouts cannot both take the last pack.
 * Returns false (and holds nothing) if any line is short.
 */
export async function reserveForOrder(
  tx: Exec,
  orderId: string,
  lines: Array<{ variantId: string; quantity: number }>,
  expiresAt: Date,
  now = new Date(),
): Promise<{ ok: true } | { ok: false; shortVariantIds: string[] }> {
  const pool = await eligibleLots(
    tx,
    [...new Set(lines.map((line) => line.variantId))],
    istDate(now),
    true,
  );
  const picks: Array<{ lotId: string; quantity: number }> = [];
  const short: string[] = [];
  for (const line of lines) {
    let needed = line.quantity;
    for (const lot of pool) {
      if (needed === 0) break;
      if (lot.variantId !== line.variantId || lot.free === 0) continue;
      const take = Math.min(lot.free, needed);
      lot.free -= take;
      needed -= take;
      picks.push({ lotId: lot.id, quantity: take });
    }
    if (needed > 0) short.push(line.variantId);
  }
  if (short.length > 0) return { ok: false, shortVariantIds: short };
  if (picks.length > 0) {
    await tx.insert(reservations).values(picks.map((pick) => ({ orderId, lotId: pick.lotId, quantity: pick.quantity, expiresAt })));
  }
  return { ok: true };
}

export async function liveReservations(db: Exec, orderId: string) {
  return db
    .select()
    .from(reservations)
    .where(and(eq(reservations.orderId, orderId), eq(reservations.status, "live")));
}

export async function releaseReservations(tx: Exec, orderId: string): Promise<void> {
  await tx
    .update(reservations)
    .set({ status: "released" })
    .where(and(eq(reservations.orderId, orderId), eq(reservations.status, "live")));
}

/** Keep a paying customer's hold alive while they retry. */
export async function extendReservations(tx: Exec, orderId: string, expiresAt: Date): Promise<void> {
  await tx
    .update(reservations)
    .set({ expiresAt })
    .where(and(eq(reservations.orderId, orderId), eq(reservations.status, "live")));
}

// ---------------------------------------------------------------- staff: lots

const LOT_CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,39}$/;

/** Record a packed lot. It starts unreleased; nothing is sold until it is released. */
export async function receiveLot(
  db: Exec,
  actor: Actor,
  input: { sku?: unknown; lotCode?: unknown; packedOn?: unknown; bestBefore?: unknown; quantity?: unknown },
): Promise<{ ok: true; lotCode: string } | Failure> {
  const lotCode = typeof input.lotCode === "string" ? input.lotCode.trim().toUpperCase() : "";
  const quantity = input.quantity;
  if (typeof input.sku !== "string" || !LOT_CODE_RE.test(lotCode) || typeof input.bestBefore !== "string" || !isCalendarDate(input.bestBefore)) {
    return fail(400, "invalid_fields", "A lot needs a SKU, a lot code (letters, numbers, dashes), and a best-before date (YYYY-MM-DD).");
  }
  if (input.packedOn != null && (typeof input.packedOn !== "string" || !isCalendarDate(input.packedOn))) {
    return fail(400, "invalid_fields", "Packed-on must be a date (YYYY-MM-DD).");
  }
  const dateProblem = lotDateProblem((input.packedOn as string | null | undefined) ?? null, input.bestBefore, istDate());
  if (dateProblem) return fail(400, "invalid_dates", dateProblem);
  if (!Number.isInteger(quantity) || (quantity as number) < 1) return fail(400, "invalid_fields", "Quantity must be a whole number of packs, 1 or more.");
  const [variant] = await db.select({ id: variants.id }).from(variants).where(eq(variants.sku, input.sku)).limit(1);
  if (!variant) return fail(404, "not_found", "No pack with that SKU.");
  try {
    await db.transaction(async (tx) => {
      const [lot] = await tx
        .insert(lots)
        .values({ lotCode, variantId: variant.id, packedOn: (input.packedOn as string | undefined) ?? null, bestBefore: input.bestBefore as string })
        .returning({ id: lots.id });
      await tx.insert(stockMovements).values({ lotId: lot.id, kind: "receive", quantity: quantity as number, actorStaffId: actor.id });
      await audit(tx, { actor, action: "lot.received", entityType: "lot", entityId: lotCode, after: { sku: input.sku, quantity, bestBefore: input.bestBefore } });
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "duplicate_lot", "That lot code is already recorded.");
    throw error;
  }
  return { ok: true, lotCode };
}

/** Release a lot for sale, or hold it (a reason is required to hold). */
export async function setLotState(
  db: Exec,
  actor: Actor,
  lotCode: string,
  next: "released" | "held",
  reason: string | null,
  now = new Date(),
): Promise<{ ok: true } | Failure> {
  const [lot] = await db.select().from(lots).where(eq(lots.lotCode, lotCode.toUpperCase())).limit(1);
  if (!lot) return fail(404, "not_found", "No lot with that code.");
  if (next === "held" && !reason?.trim()) return fail(400, "reason_required", "Say why the lot is held.");
  if (next === "released" && lot.bestBefore < istDate(now)) return fail(409, "lot_expired", "This lot is past its best-before date.");
  if (lot.state === "written_off" || lot.state === "expired") return fail(409, "lot_closed", `This lot is ${lot.state.replace("_", " ")}.`);
  await db.update(lots).set({ state: next, holdReason: next === "held" ? reason!.trim() : null }).where(eq(lots.id, lot.id));
  await audit(db, { actor, action: `lot.${next}`, entityType: "lot", entityId: lot.lotCode, reason: reason ?? undefined, before: { state: lot.state }, after: { state: next } });
  return { ok: true };
}

export async function listLots(db: Exec) {
  return db
    .select({
      lotCode: lots.lotCode,
      sku: variants.sku,
      state: lots.state,
      holdReason: lots.holdReason,
      packedOn: lots.packedOn,
      bestBefore: lots.bestBefore,
      onHand: onHandSql,
      reserved: reservedSql,
    })
    .from(lots)
    .innerJoin(variants, eq(variants.id, lots.variantId))
    .orderBy(asc(variants.sku), asc(lots.bestBefore));
}

/** Units on hand in a lot that no order is holding. */
async function lotForChange(db: Exec, lotCode: string) {
  const [lot] = await db
    .select({ id: lots.id, lotCode: lots.lotCode, state: lots.state, onHand: onHandSql, reserved: reservedSql })
    .from(lots)
    .where(eq(lots.lotCode, lotCode.trim().toUpperCase()))
    .for("update");
  return lot ?? null;
}

/**
 * Write off damaged or unsellable packs, or correct a count. A reason is
 * always required. Units held for orders cannot be removed.
 */
export async function changeLotStock(
  db: Exec,
  actor: Actor,
  lotCode: string,
  input: { kind?: unknown; quantity?: unknown; reason?: unknown },
): Promise<{ ok: true; onHand: number } | Failure> {
  const kind = input.kind;
  const quantity = input.quantity;
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (kind !== "write_off" && kind !== "adjust") return fail(400, "invalid_fields", "Choose write-off or adjust.");
  if (!Number.isInteger(quantity) || quantity === 0) return fail(400, "invalid_fields", "Enter a whole number of packs (not zero).");
  if (kind === "write_off" && (quantity as number) < 0) return fail(400, "invalid_fields", "Write off a positive number of packs.");
  if (!reason) return fail(400, "reason_required", "Say why the stock changed.");
  const delta = kind === "write_off" ? -(quantity as number) : (quantity as number);
  return db.transaction(async (tx) => {
    const lot = await lotForChange(tx, lotCode);
    if (!lot) return fail(404, "not_found", "No lot with that code.");
    const free = lot.onHand - lot.reserved;
    if (delta < 0 && -delta > free) {
      return fail(409, "held_for_orders", `Only ${free} of ${lot.onHand} packs are free; the rest are held for orders.`);
    }
    await tx.insert(stockMovements).values({ lotId: lot.id, kind, quantity: delta, reason, actorStaffId: actor.id });
    const onHand = lot.onHand + delta;
    // Only when no store still holds packs from this lot.
    if (kind === "write_off" && onHand === 0 && (await lotTotal(tx, lot.id)) === 0) await tx.update(lots).set({ state: "written_off" }).where(eq(lots.id, lot.id));
    await audit(tx, { actor, action: `lot.${kind}`, entityType: "lot", entityId: lot.lotCode, reason, before: { onHand: lot.onHand }, after: { onHand } });
    return { ok: true as const, onHand };
  });
}

/** One lot with its movement ledger and the orders holding it. */
export async function lotDetail(db: Exec, lotCode: string) {
  const [lot] = await db
    .select({
      id: lots.id,
      lotCode: lots.lotCode,
      sku: variants.sku,
      state: lots.state,
      holdReason: lots.holdReason,
      packedOn: lots.packedOn,
      bestBefore: lots.bestBefore,
      onHand: onHandSql,
      reserved: reservedSql,
    })
    .from(lots)
    .innerJoin(variants, eq(variants.id, lots.variantId))
    .where(eq(lots.lotCode, lotCode.trim().toUpperCase()))
    .limit(1);
  if (!lot) return null;
  const movements = await db
    .select({
      id: stockMovements.id,
      kind: stockMovements.kind,
      quantity: stockMovements.quantity,
      reason: stockMovements.reason,
      at: stockMovements.at,
      orderReference: orders.reference,
      by: staffUsers.name,
    })
    .from(stockMovements)
    .leftJoin(orders, eq(orders.id, stockMovements.orderId))
    .leftJoin(staffUsers, eq(staffUsers.id, stockMovements.actorStaffId))
    .where(eq(stockMovements.lotId, lot.id))
    .orderBy(asc(stockMovements.at), asc(stockMovements.id));
  const holds = await db
    .select({ quantity: reservations.quantity, expiresAt: reservations.expiresAt, orderReference: orders.reference })
    .from(reservations)
    .innerJoin(orders, eq(orders.id, reservations.orderId))
    .where(and(eq(reservations.lotId, lot.id), eq(reservations.status, "live")));
  return { lot, movements, holds };
}
