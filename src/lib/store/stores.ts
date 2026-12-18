/**
 * Stock at locations and transfers between them.
 *
 * - Main stock (location null) is what the website sells; its numbers are
 *   unchanged by this module except when stock is transferred out or in.
 * - A location's stock of a lot is the sum of that lot's movements there.
 * - Transfers: requested → approved → in transit (dispatched) → received.
 *   Dispatch takes earliest-expiry released lots from the source; receipt
 *   records what arrived, what was damaged and what was short. Only what
 *   arrived in good condition goes on the destination's shelf.
 * - People limited to assigned locations act only where they are assigned;
 *   only people with all-location access act on main stock.
 */
import { and, asc, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { audit } from "../audit";
import type { StaffIdentity } from "../auth/staff";
import { locations, lots, productRevisions, products, stockMovements, stockTransferLines, stockTransfers, variants } from "../db/schema";
import { can, isSuperAdmin } from "../roles";
import { Abort, fail, istDate, type Exec, type Failure } from "./common";
import { canUseLocation } from "./locations";

export type Place = string | null;
type Who = Pick<StaffIdentity, "id" | "roleKey" | "permissions" | "locationScope" | "locationIds">;

/** May this person act at this place? Main stock needs all-location access. */
export function canUsePlace(who: Who, place: Place): boolean {
  return place === null ? who.locationScope === "all" : canUseLocation(who, place);
}

const placeRefusal = (who: Who, place: Place): Failure | null =>
  canUsePlace(who, place) ? null : fail(403, "location_forbidden", place === null ? "Only staff with access to every location can move main stock." : "You are not assigned to that location.");

const atPlace = (place: Place) => (place === null ? isNull(stockMovements.locationId) : eq(stockMovements.locationId, place));

/** Live online holds count against main stock only. */
const reservedSql = (place: Place) =>
  place === null ? sql<number>`coalesce((select sum(r.quantity) from reservations r where r.lot_id = "lots"."id" and r.status = 'live'), 0)::int` : sql<number>`0`;

export type ShelfLot = { lotId: string; lotCode: string; variantId: string; sku: string; bestBefore: string; state: string; onHand: number; free: number };

/** Lots with stock at a place, earliest best-before first. `lock` locks the lot rows (use inside a transaction). */
export async function shelf(db: Exec, place: Place, options: { variantIds?: string[]; lock?: boolean; sellableOn?: string } = {}): Promise<ShelfLot[]> {
  const onHand = sql<number>`coalesce(sum(${stockMovements.quantity}), 0)::int`;
  const conditions = [atPlace(place)];
  if (options.variantIds) conditions.push(inArray(lots.variantId, options.variantIds.length ? options.variantIds : ["00000000-0000-0000-0000-000000000000"]));
  if (options.sellableOn) conditions.push(eq(lots.state, "released"), gte(lots.bestBefore, options.sellableOn));
  if (options.lock) {
    // Lock the lots first so two tills (or a till and a transfer) cannot take the same packs.
    const ids = await db
      .select({ id: lots.id })
      .from(lots)
      .where(options.variantIds ? inArray(lots.variantId, options.variantIds.length ? options.variantIds : ["00000000-0000-0000-0000-000000000000"]) : sql`true`)
      .for("update");
    if (ids.length === 0) return [];
  }
  const rows = await db
    .select({
      lotId: lots.id,
      lotCode: lots.lotCode,
      variantId: lots.variantId,
      sku: variants.sku,
      bestBefore: lots.bestBefore,
      state: lots.state,
      onHand,
      reserved: reservedSql(place),
    })
    .from(stockMovements)
    .innerJoin(lots, eq(lots.id, stockMovements.lotId))
    .innerJoin(variants, eq(variants.id, lots.variantId))
    .where(and(...conditions))
    .groupBy(lots.id, variants.sku)
    .orderBy(asc(lots.bestBefore), asc(lots.lotCode));
  return rows
    .filter((row) => row.onHand !== 0)
    .map((row) => ({ lotId: row.lotId, lotCode: row.lotCode, variantId: row.variantId, sku: row.sku, bestBefore: row.bestBefore, state: row.state, onHand: row.onHand, free: Math.max(0, row.onHand - row.reserved) }));
}

/**
 * Stock by pack across main stock and every location the person may see.
 * `sellable` counts released, in-date packs not held for online orders.
 */
export async function stockOverview(db: Exec, who: Who, now = new Date()) {
  const today = istDate(now);
  const places: Array<{ id: Place; code: string; name: string; kind: string }> = [];
  if (who.locationScope === "all") places.push({ id: null, code: "MAIN", name: "Main stock (website)", kind: "main" });
  const rows = await db.select().from(locations).where(eq(locations.active, true)).orderBy(asc(locations.code));
  for (const row of rows) if (canUseLocation(who, row.id)) places.push({ id: row.id, code: row.code, name: row.name, kind: row.kind });
  const packs = await db
    .select({ variantId: variants.id, sku: variants.sku, minStockAlert: variants.minStockAlert, name: productRevisions.name })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .leftJoin(productRevisions, and(eq(productRevisions.productId, products.id), eq(productRevisions.revision, sql`(select max(pr.revision) from product_revisions pr where pr.product_id = ${products.id})`)))
    .orderBy(asc(variants.sku));
  const byPlace = await Promise.all(places.map(async (place) => ({ place, lots: await shelf(db, place.id) })));
  return {
    places,
    packs: packs.map((pack) => {
      const cells = byPlace.map(({ place, lots: list }) => {
        const mine = list.filter((lot) => lot.variantId === pack.variantId);
        const onHand = mine.reduce((sum, lot) => sum + lot.onHand, 0);
        const sellable = mine.filter((lot) => lot.state === "released" && lot.bestBefore >= today).reduce((sum, lot) => sum + lot.free, 0);
        return { place: place.code, onHand, sellable, low: pack.minStockAlert != null && sellable <= pack.minStockAlert };
      });
      return { sku: pack.sku, name: pack.name, minStockAlert: pack.minStockAlert, cells, totalOnHand: cells.reduce((sum, cell) => sum + cell.onHand, 0) };
    }),
  };
}

// ---------------------------------------------------------------- transfers

type TransferRow = typeof stockTransfers.$inferSelect;

async function placeFromCode(db: Exec, code: unknown): Promise<{ ok: true; place: Place } | Failure> {
  if (code === null || code === undefined || code === "" || code === "MAIN") return { ok: true, place: null };
  if (typeof code !== "string") return fail(400, "invalid_fields", "Choose a location.");
  const [row] = await db.select().from(locations).where(eq(locations.code, code.trim().toUpperCase())).limit(1);
  if (!row) return fail(400, "unknown_location", `No location with code ${code}.`);
  if (!row.active) return fail(409, "invalid_fields", `${row.name} is closed.`);
  return { ok: true, place: row.id };
}

async function loadTransfer(db: Exec, number: string, lock = false) {
  const query = db.select().from(stockTransfers).where(eq(stockTransfers.number, number.trim().toUpperCase())).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  return row ?? null;
}

const transferNumber = () => `TR-${istDate().replace(/-/g, "")}-${randomBytes(3).toString("hex").toUpperCase()}`;

/** Ask for stock to move. Body: { from: code|"MAIN", to: code|"MAIN", lines: [{ sku, quantity }], note? } */
export async function requestTransfer(db: Exec, actor: StaffIdentity, input: Record<string, unknown>): Promise<{ ok: true; number: string } | Failure> {
  const from = await placeFromCode(db, input.from);
  if (!from.ok) return from;
  const to = await placeFromCode(db, input.to);
  if (!to.ok) return to;
  if (from.place === to.place) return fail(400, "invalid_fields", "Choose two different places.");
  // A requester must belong to one end of the transfer.
  if (!canUsePlace(actor, from.place) && !canUsePlace(actor, to.place)) return fail(403, "location_forbidden", "You are not assigned to either location.");
  const raw = Array.isArray(input.lines) ? input.lines : [];
  const lines = raw.map((line) => line as { sku?: unknown; quantity?: unknown });
  if (lines.length === 0 || lines.length > 100) return fail(400, "invalid_fields", "Add between 1 and 100 lines.");
  if (lines.some((line) => typeof line.sku !== "string" || !Number.isInteger(line.quantity) || (line.quantity as number) < 1 || (line.quantity as number) > 100_000)) {
    return fail(400, "invalid_fields", "Each line needs a SKU and a whole number of packs.");
  }
  const skus = [...new Set(lines.map((line) => (line.sku as string).trim().toUpperCase()))];
  if (skus.length !== lines.length) return fail(400, "invalid_fields", "List each SKU once.");
  const packs = await db.select({ id: variants.id, sku: variants.sku }).from(variants).where(inArray(variants.sku, skus));
  const missing = skus.filter((sku) => !packs.some((pack) => pack.sku === sku));
  if (missing.length) return fail(404, "not_found", `Unknown SKU: ${missing.join(", ")}.`);
  const number = transferNumber();
  await db.transaction(async (tx) => {
    const [transfer] = await tx
      .insert(stockTransfers)
      .values({ number, fromLocationId: from.place, toLocationId: to.place, note: typeof input.note === "string" ? input.note.trim().slice(0, 500) || null : null, requestedBy: actor.id })
      .returning({ id: stockTransfers.id });
    await tx.insert(stockTransferLines).values(
      lines.map((line) => ({ transferId: transfer.id, variantId: packs.find((pack) => pack.sku === (line.sku as string).trim().toUpperCase())!.id, quantity: line.quantity as number })),
    );
    await audit(tx, { actor, action: "transfer.requested", entityType: "transfer", entityId: number, locationId: to.place ?? from.place, after: { from: input.from ?? "MAIN", to: input.to ?? "MAIN", lines } });
  });
  return { ok: true, number };
}

/** Approve or reject. The source decides; nobody approves their own request (Super Admin excepted). */
export async function decideTransfer(db: Exec, actor: StaffIdentity, number: string, input: { approve?: unknown; reason?: unknown }): Promise<{ ok: true; status: string } | Failure> {
  if (typeof input.approve !== "boolean") return fail(400, "invalid_fields", "Say approve true or false.");
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!input.approve && !reason) return fail(400, "reason_required", "Say why it is rejected.");
  return db.transaction(async (tx) => {
    const transfer = await loadTransfer(tx, number, true);
    if (!transfer) return fail(404, "not_found", "No transfer with that number.");
    if (transfer.status !== "requested") return fail(409, "wrong_state", `This transfer is ${transfer.status.replace("_", " ")}.`);
    const refusal = placeRefusal(actor, transfer.fromLocationId);
    if (refusal) return refusal;
    if (transfer.requestedBy === actor.id && !isSuperAdmin(actor)) return fail(403, "self_approval", "Someone else must approve a transfer you requested.");
    const status = input.approve ? "approved" : "rejected";
    await tx
      .update(stockTransfers)
      .set({ status, approvedBy: actor.id, approvedAt: new Date(), closeReason: input.approve ? null : reason })
      .where(eq(stockTransfers.id, transfer.id));
    await audit(tx, { actor, action: `transfer.${status}`, entityType: "transfer", entityId: transfer.number, locationId: transfer.fromLocationId, reason: reason || undefined });
    return { ok: true as const, status };
  });
}

/** Cancel before dispatch (requester or source). */
export async function cancelTransfer(db: Exec, actor: StaffIdentity, number: string, reason: unknown): Promise<{ ok: true } | Failure> {
  const why = typeof reason === "string" ? reason.trim() : "";
  if (!why) return fail(400, "reason_required", "Say why it is cancelled.");
  return db.transaction(async (tx) => {
    const transfer = await loadTransfer(tx, number, true);
    if (!transfer) return fail(404, "not_found", "No transfer with that number.");
    if (transfer.status !== "requested" && transfer.status !== "approved") return fail(409, "wrong_state", "Only a transfer that has not left can be cancelled.");
    if (transfer.requestedBy !== actor.id && !canUsePlace(actor, transfer.fromLocationId)) return fail(403, "location_forbidden", "You are not assigned to the sending location.");
    await tx.update(stockTransfers).set({ status: "cancelled", closeReason: why }).where(eq(stockTransfers.id, transfer.id));
    await audit(tx, { actor, action: "transfer.cancelled", entityType: "transfer", entityId: transfer.number, reason: why });
    return { ok: true as const };
  });
}

/** Send it: take earliest-expiry released stock from the source. All lines or nothing. */
export async function dispatchTransfer(db: Exec, actor: StaffIdentity, number: string, now = new Date()): Promise<{ ok: true } | Failure> {
  try {
    return await db.transaction(async (tx) => {
      const transfer = await loadTransfer(tx, number, true);
      if (!transfer) return fail(404, "not_found", "No transfer with that number.");
      if (transfer.status !== "approved") return fail(409, "wrong_state", transfer.status === "requested" ? "Approve the transfer first." : `This transfer is ${transfer.status.replace("_", " ")}.`);
      const refusal = placeRefusal(actor, transfer.fromLocationId);
      if (refusal) return refusal;
      const lines = await tx.select().from(stockTransferLines).where(eq(stockTransferLines.transferId, transfer.id));
      const pool = await shelf(tx, transfer.fromLocationId, { variantIds: lines.map((line) => line.variantId), lock: true, sellableOn: istDate(now) });
      for (const line of lines) {
        let needed = line.quantity;
        const picks: Array<{ lotId: string; quantity: number }> = [];
        for (const lot of pool) {
          if (needed === 0) break;
          if (lot.variantId !== line.variantId || lot.free <= 0) continue;
          const take = Math.min(lot.free, needed);
          lot.free -= take;
          needed -= take;
          picks.push({ lotId: lot.lotId, quantity: take });
        }
        if (needed > 0) {
          const sku = pool.find((lot) => lot.variantId === line.variantId)?.sku ?? "a pack";
          throw new Abort(fail(409, "not_enough_stock", `Not enough released, in-date stock of ${sku} at the source (${line.quantity - needed} of ${line.quantity}).`));
        }
        for (const pick of picks) {
          await tx.insert(stockMovements).values({
            lotId: pick.lotId,
            kind: "transfer_out",
            quantity: -pick.quantity,
            locationId: transfer.fromLocationId,
            transferId: transfer.id,
            reason: `Transfer ${transfer.number}`,
            actorStaffId: actor.id,
            at: now,
          });
        }
        await tx.update(stockTransferLines).set({ picks }).where(eq(stockTransferLines.id, line.id));
      }
      await tx.update(stockTransfers).set({ status: "in_transit", dispatchedBy: actor.id, dispatchedAt: now }).where(eq(stockTransfers.id, transfer.id));
      await audit(tx, { actor, action: "transfer.dispatched", entityType: "transfer", entityId: transfer.number, locationId: transfer.fromLocationId });
      return { ok: true as const };
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure;
    throw error;
  }
}

/**
 * Record what arrived. Body: { lines: [{ sku, received, damaged }] }; the rest
 * of each line is short. Good packs go on the destination shelf from the same
 * lots, earliest expiry first; damaged and short packs do not.
 */
export async function receiveTransfer(db: Exec, actor: StaffIdentity, number: string, input: { lines?: unknown; note?: unknown }, now = new Date()): Promise<{ ok: true; short: number; damaged: number } | Failure> {
  const given = Array.isArray(input.lines) ? (input.lines as Array<{ sku?: unknown; received?: unknown; damaged?: unknown }>) : [];
  return db.transaction(async (tx) => {
    const transfer = await loadTransfer(tx, number, true);
    if (!transfer) return fail(404, "not_found", "No transfer with that number.");
    if (transfer.status !== "in_transit") return fail(409, "wrong_state", transfer.status === "received" ? "This transfer was already received." : "Only a dispatched transfer can be received.");
    const refusal = placeRefusal(actor, transfer.toLocationId);
    if (refusal) return refusal;
    const lines = await tx
      .select({ line: stockTransferLines, sku: variants.sku })
      .from(stockTransferLines)
      .innerJoin(variants, eq(variants.id, stockTransferLines.variantId))
      .where(eq(stockTransferLines.transferId, transfer.id));
    let short = 0;
    let damaged = 0;
    for (const { line, sku } of lines) {
      const entry = given.find((item) => typeof item.sku === "string" && item.sku.trim().toUpperCase() === sku);
      if (!entry) return fail(400, "invalid_fields", `Say how many of ${sku} arrived.`);
      const received = entry.received;
      const broken = entry.damaged ?? 0;
      if (!Number.isInteger(received) || !Number.isInteger(broken) || (received as number) < 0 || (broken as number) < 0 || (received as number) + (broken as number) > line.quantity) {
        return fail(400, "invalid_fields", `${sku}: received plus damaged must be whole packs, at most ${line.quantity}.`);
      }
      const lineShort = line.quantity - (received as number) - (broken as number);
      short += lineShort;
      damaged += broken as number;
      let left = received as number;
      for (const pick of (line.picks as Array<{ lotId: string; quantity: number }> | null) ?? []) {
        if (left === 0) break;
        const put = Math.min(left, pick.quantity);
        left -= put;
        await tx.insert(stockMovements).values({
          lotId: pick.lotId,
          kind: "transfer_in",
          quantity: put,
          locationId: transfer.toLocationId,
          transferId: transfer.id,
          reason: `Transfer ${transfer.number}`,
          actorStaffId: actor.id,
          at: now,
        });
      }
      await tx
        .update(stockTransferLines)
        .set({ receivedQuantity: received as number, damagedQuantity: broken as number, shortQuantity: lineShort })
        .where(eq(stockTransferLines.id, line.id));
    }
    const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) || null : null;
    await tx.update(stockTransfers).set({ status: "received", receivedBy: actor.id, receivedAt: now, closeReason: note }).where(eq(stockTransfers.id, transfer.id));
    await audit(tx, {
      actor,
      action: short || damaged ? "transfer.received_with_loss" : "transfer.received",
      entityType: "transfer",
      entityId: transfer.number,
      locationId: transfer.toLocationId,
      reason: note ?? undefined,
      after: { short, damaged },
    });
    return { ok: true as const, short, damaged };
  });
}

/** Transfers this person may see (all, or those touching their locations), newest first. */
export async function listTransfers(db: Exec, who: Who, limit = 200) {
  const all = who.locationScope === "all";
  const rows = await db
    .select()
    .from(stockTransfers)
    .where(
      all
        ? sql`true`
        : or(
            inArray(stockTransfers.fromLocationId, who.locationIds.length ? who.locationIds : ["00000000-0000-0000-0000-000000000000"]),
            inArray(stockTransfers.toLocationId, who.locationIds.length ? who.locationIds : ["00000000-0000-0000-0000-000000000000"]),
          ),
    )
    .orderBy(desc(stockTransfers.requestedAt))
    .limit(limit);
  if (rows.length === 0) return [];
  const lines = await db
    .select({ transferId: stockTransferLines.transferId, sku: variants.sku, quantity: stockTransferLines.quantity, received: stockTransferLines.receivedQuantity, damaged: stockTransferLines.damagedQuantity, short: stockTransferLines.shortQuantity })
    .from(stockTransferLines)
    .innerJoin(variants, eq(variants.id, stockTransferLines.variantId))
    .where(inArray(stockTransferLines.transferId, rows.map((row) => row.id)));
  const places = await db.select({ id: locations.id, code: locations.code, name: locations.name }).from(locations);
  const name = (id: string | null) => (id === null ? { code: "MAIN", name: "Main stock" } : (places.find((row) => row.id === id) ?? { code: "?", name: "Unknown" }));
  return rows.map((row: TransferRow) => ({
    number: row.number,
    status: row.status,
    from: name(row.fromLocationId),
    to: name(row.toLocationId),
    note: row.note,
    closeReason: row.closeReason,
    requestedAt: row.requestedAt,
    dispatchedAt: row.dispatchedAt,
    receivedAt: row.receivedAt,
    lines: lines
      .filter((line) => line.transferId === row.id)
      .map((line) => ({ sku: line.sku, quantity: line.quantity, received: line.received, damaged: line.damaged, short: line.short })),
    // What this person may do next.
    canDecide: row.status === "requested" && canUsePlace(who, row.fromLocationId) && can(who, "stock.transfer_approve"),
    canDispatch: row.status === "approved" && canUsePlace(who, row.fromLocationId),
    canReceive: row.status === "in_transit" && canUsePlace(who, row.toLocationId),
  }));
}

/** Total packs of a lot across every place (used before marking a lot written off). */
export async function lotTotal(db: Exec, lotId: string): Promise<number> {
  const [row] = await db.select({ total: sql<number>`coalesce(sum(${stockMovements.quantity}), 0)::int` }).from(stockMovements).where(eq(stockMovements.lotId, lotId));
  return row?.total ?? 0;
}

