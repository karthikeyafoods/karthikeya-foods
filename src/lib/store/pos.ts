/**
 * Store counter billing (POS).
 *
 * - A cashier opens a shift at a counter in a store they are assigned to,
 *   counting the cash float. One open shift per counter.
 * - Prices are the published selling prices. A line discount needs
 *   pos.discount; going below a pack's minimum price, or discounting a pack
 *   that has no minimum price set, needs pos.manage.
 * - Completing a bill, in ONE transaction: takes the packs from this store's
 *   shelf (earliest expiry first), gives the next invoice number for the store
 *   and financial year, records the payments and cash, and writes a paid (or
 *   credit) retail order so reports, GST and the ledger count the sale once.
 *   The till sends a client key; a retry with the same key returns the same
 *   bill and never takes stock twice.
 * - UPI and card payments must be confirmed by the cashier before completion;
 *   a failed attempt is kept for the record and does not count.
 * - Returns (pos.manage) refund against a completed bill, never more than was
 *   sold, and put good packs back on this store's shelf.
 * - Closing a shift compares counted cash with the drawer's expected cash.
 */
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { audit } from "../audit";
import type { StaffIdentity } from "../auth/staff";
import {
  tradeAccounts,
  billingCounters,
  cashMovements,
  costVersions,
  financeEvents,
  invoiceSequences,
  locations,
  orderLineLots,
  orderLines,
  orderReturns,
  orders,
  posBills,
  posPayments,
  posReturns,
  posShifts,
  priceRevisions,
  productRevisions,
  products,
  refunds,
  stockMovements,
  variants,
} from "../db/schema";
import { can } from "../roles";
import { Abort, fail, isUniqueViolation, istDate, newOrderReference, normalisePhone, type Exec, type Failure } from "./common";
import { canUseLocation } from "./locations";
import { includedTax } from "./pricing";
import { outstandingFor } from "./trade";
import { shelf } from "./stores";

type Staff = StaffIdentity;
const METHODS = ["cash", "upi", "card", "credit"] as const;
type Method = (typeof METHODS)[number];
const MAX_LINES = 60;

/** Indian financial year for a date (April to March), e.g. "2026-27". */
export function financialYear(day: string): string {
  const [year, month] = day.split("-").map(Number);
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- shifts

export async function openShift(db: Exec, actor: Staff, input: { counterId?: unknown; openingCashPaise?: unknown }, now = new Date()): Promise<{ ok: true; shiftId: string } | Failure> {
  if (typeof input.counterId !== "string") return fail(400, "invalid_fields", "Choose a counter.");
  if (!Number.isInteger(input.openingCashPaise) || (input.openingCashPaise as number) < 0) return fail(400, "invalid_fields", "Count the opening cash in whole paise (0 or more).");
  const [counter] = await db
    .select({ counter: billingCounters, location: locations })
    .from(billingCounters)
    .innerJoin(locations, eq(locations.id, billingCounters.locationId))
    .where(eq(billingCounters.id, input.counterId))
    .limit(1);
  if (!counter) return fail(404, "not_found", "No such counter.");
  if (!counter.counter.active || !counter.location.active) return fail(409, "invalid_fields", "That counter or store is closed.");
  if (!canUseLocation(actor, counter.location.id)) return fail(403, "location_forbidden", "You are not assigned to that store.");
  if (!(await myCounters(db, actor)).some(c => c.id === counter.counter.id)) return fail(403, "location_forbidden", "Ask an administrator to assign this counter.");
  try {
    const [shift] = await db
      .insert(posShifts)
      .values({ locationId: counter.location.id, counterId: counter.counter.id, staffId: actor.id, openingCashPaise: input.openingCashPaise as number, openedAt: now })
      .returning({ id: posShifts.id });
    await audit(db, { actor, action: "pos.shift_opened", entityType: "shift", entityId: shift.id, locationId: counter.location.id, after: { counter: counter.counter.code, openingCashPaise: input.openingCashPaise } });
    return { ok: true, shiftId: shift.id };
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "shift_open", "This counter already has an open shift. Close it first.");
    throw error;
  }
}

/** The person's open shift, with its store and counter. */
export async function myShift(db: Exec, actor: Staff) {
  const [row] = await db
    .select({ shift: posShifts, location: locations, counter: billingCounters })
    .from(posShifts)
    .innerJoin(locations, eq(locations.id, posShifts.locationId))
    .innerJoin(billingCounters, eq(billingCounters.id, posShifts.counterId))
    .where(and(eq(posShifts.staffId, actor.id), eq(posShifts.status, "open")))
    .orderBy(desc(posShifts.openedAt))
    .limit(1);
  return row && (await myCounters(db, actor)).some(c => c.id === row.counter.id) ? row : null;
}

async function drawerCash(db: Exec, shiftId: string): Promise<number> {
  const [row] = await db.select({ total: sql<number>`coalesce(sum(${cashMovements.amountPaise}), 0)::int` }).from(cashMovements).where(eq(cashMovements.shiftId, shiftId));
  return row?.total ?? 0;
}

/** Money put in or taken out of the drawer (not a sale), with a reason. */
export async function moveCash(db: Exec, actor: Staff, input: { kind?: unknown; amountPaise?: unknown; reason?: unknown }): Promise<{ ok: true } | Failure> {
  const shift = await myShift(db, actor);
  if (!shift) return fail(409, "no_shift", "Open a shift first.");
  if (input.kind !== "pay_in" && input.kind !== "pay_out") return fail(400, "invalid_fields", "Choose pay in or pay out.");
  if (!Number.isInteger(input.amountPaise) || (input.amountPaise as number) <= 0) return fail(400, "invalid_fields", "Enter an amount in whole paise.");
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) return fail(400, "reason_required", "Say what the cash was for.");
  const amount = input.kind === "pay_in" ? (input.amountPaise as number) : -(input.amountPaise as number);
  if (amount < 0 && shift.shift.openingCashPaise + (await drawerCash(db, shift.shift.id)) + amount < 0) return fail(409, "invalid_fields", "There is not that much cash in the drawer.");
  await db.insert(cashMovements).values({ shiftId: shift.shift.id, kind: input.kind, amountPaise: amount, reason, staffId: actor.id });
  await audit(db, { actor, action: `pos.cash_${input.kind}`, entityType: "shift", entityId: shift.shift.id, locationId: shift.location.id, reason, after: { amountPaise: amount } });
  return { ok: true };
}

/** Close a shift: count the cash. Your own shift, or anyone's at your store with pos.manage. */
export async function closeShift(db: Exec, actor: Staff, input: { shiftId?: unknown; countedCashPaise?: unknown; note?: unknown }, now = new Date()) {
  if (!Number.isInteger(input.countedCashPaise) || (input.countedCashPaise as number) < 0) return fail(400, "invalid_fields", "Enter the counted cash in whole paise.");
  return db.transaction(async (tx) => {
    const id = typeof input.shiftId === "string" ? input.shiftId : (await myShift(tx, actor))?.shift.id;
    if (!id) return fail(409, "no_shift", "There is no open shift to close.");
    const [shift] = await tx.select().from(posShifts).where(eq(posShifts.id, id)).for("update");
    if (!shift || shift.status !== "open") return fail(409, "no_shift", "That shift is not open.");
    if (shift.staffId !== actor.id && !(can(actor, "pos.manage") && canUseLocation(actor, shift.locationId))) return fail(403, "forbidden", "Only the cashier or a store manager can close this shift.");
    const held = await tx.select({ id: posBills.id }).from(posBills).where(and(eq(posBills.shiftId, id), eq(posBills.status, "held")));
    if (held.length) return fail(409, "held_bills", `Finish or void the ${held.length} held bill(s) first.`);
    const expected = shift.openingCashPaise + (await drawerCash(tx, id));
    const counted = input.countedCashPaise as number;
    const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) || null : null;
    if (counted !== expected && !note) return fail(400, "reason_required", `The count is ${counted > expected ? "over" : "short"} by ₹${(Math.abs(counted - expected) / 100).toFixed(2)}. Add a note to close.`);
    await tx.update(posShifts).set({ status: "closed", closedAt: now, closedBy: actor.id, expectedCashPaise: expected, countedCashPaise: counted, closeNote: note }).where(eq(posShifts.id, id));
    await audit(tx, { actor, action: "pos.shift_closed", entityType: "shift", entityId: id, locationId: shift.locationId, reason: note ?? undefined, after: { expected, counted, difference: counted - expected } });
    return { ok: true as const, expectedCashPaise: expected, countedCashPaise: counted, differencePaise: counted - expected };
  });
}

// ---------------------------------------------------------------- catalogue at the counter

/** Packs a store can sell: published, sold in store, priced, with this store's sellable stock. Never private prices. */
export async function counterCatalogue(db: Exec, locationId: string, query = "", now = new Date()) {
  const rows = await db
    .select({
      variantId: variants.id,
      sku: variants.sku,
      barcode: variants.barcode,
      weightGrams: variants.weightGrams,
      label: variants.label,
      taxRateBasisPoints: variants.taxRateBasisPoints,
      name: productRevisions.name,
      nameTe: productRevisions.nameTe,
      mrpPaise: priceRevisions.mrpPaise,
      pricePaise: priceRevisions.sellingPricePaise,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productRevisions, and(eq(productRevisions.productId, products.id), eq(productRevisions.revision, products.publishedRevision)))
    .innerJoin(priceRevisions, and(eq(priceRevisions.variantId, variants.id), eq(priceRevisions.revision, variants.publishedPriceRevision)))
    .where(and(eq(products.publishState, "published"), eq(products.availableInStore, true), eq(variants.availableInStore, true), sql`${variants.publishState} <> 'archived'`))
    .orderBy(asc(productRevisions.name), asc(variants.weightGrams));
  const q = query.trim().toLowerCase();
  const matching = rows.filter((row) => !q || row.sku.toLowerCase().includes(q) || row.barcode?.toLowerCase() === q || row.name.toLowerCase().includes(q) || (row.nameTe ?? "").includes(query.trim()));
  const stock = await shelf(db, locationId, { variantIds: matching.map((row) => row.variantId), sellableOn: istDate(now) });
  return matching.map((row) => ({ ...row, inStock: stock.filter((lot) => lot.variantId === row.variantId).reduce((sum, lot) => sum + lot.free, 0) }));
}

// ---------------------------------------------------------------- pricing a cart

type CartLine = { sku: string; quantity: number; discountPaise: number };

function parseCart(raw: unknown): CartLine[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_LINES) return null;
  const lines: CartLine[] = [];
  for (const item of raw) {
    const line = item as { sku?: unknown; quantity?: unknown; discountPaise?: unknown };
    const discount = line.discountPaise ?? 0;
    if (typeof line.sku !== "string" || !Number.isInteger(line.quantity) || (line.quantity as number) < 1 || (line.quantity as number) > 999 || !Number.isInteger(discount) || (discount as number) < 0) return null;
    const sku = line.sku.trim().toUpperCase();
    const same = lines.find((existing) => existing.sku === sku);
    if (same) {
      same.quantity += line.quantity as number;
      same.discountPaise += discount as number;
    } else lines.push({ sku, quantity: line.quantity as number, discountPaise: discount as number });
  }
  return lines;
}

/** Price a cart at today's published prices and check discounts against the person's permissions. */
export async function priceCart(db: Exec, actor: Staff, rawCart: unknown) {
  const cart = parseCart(rawCart);
  if (!cart) return fail(400, "invalid_fields", `Each line needs a SKU, 1–999 packs and a discount of 0 or more paise (up to ${MAX_LINES} lines).`);
  const rows = await db
    .select({
      variantId: variants.id,
      sku: variants.sku,
      taxRateBasisPoints: variants.taxRateBasisPoints,
      packState: variants.publishState,
      packInStore: variants.availableInStore,
      productInStore: products.availableInStore,
      productState: products.publishState,
      name: productRevisions.name,
      pricePaise: priceRevisions.sellingPricePaise,
      minimumPricePaise: priceRevisions.minimumPricePaise,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .leftJoin(productRevisions, and(eq(productRevisions.productId, products.id), eq(productRevisions.revision, products.publishedRevision)))
    .leftJoin(priceRevisions, and(eq(priceRevisions.variantId, variants.id), eq(priceRevisions.revision, variants.publishedPriceRevision)))
    .where(inArray(variants.sku, cart.map((line) => line.sku)));
  const lines = [];
  for (const line of cart) {
    const pack = rows.find((row) => row.sku === line.sku);
    if (!pack || pack.productState !== "published" || !pack.name || !pack.productInStore || !pack.packInStore || pack.packState === "archived") {
      return fail(422, "not_purchasable", `${line.sku} is not sold in store.`);
    }
    if (pack.pricePaise == null) return fail(422, "not_purchasable", `${pack.name} has no published price.`);
    if (pack.taxRateBasisPoints == null) return fail(422, "not_purchasable", `${pack.name} has no GST rate set.`);
    const gross = pack.pricePaise * line.quantity;
    if (line.discountPaise > gross) return fail(422, "invalid_fields", `The discount on ${pack.name} is more than the line.`);
    if (line.discountPaise > 0 && !can(actor, "pos.discount")) return fail(403, "forbidden", "Your role cannot give discounts.");
    const net = gross - line.discountPaise;
    // The minimum price is the cashier's limit. With none set there is no
    // agreed limit, so only a store manager may discount (fail closed).
    if (line.discountPaise > 0 && pack.minimumPricePaise == null && !can(actor, "pos.manage")) {
      return fail(403, "below_minimum_price", `${pack.name} has no minimum price set, so a discount needs a store manager.`);
    }
    if (pack.minimumPricePaise != null && net < pack.minimumPricePaise * line.quantity && !can(actor, "pos.manage")) {
      return fail(403, "below_minimum_price", `${pack.name} cannot go below its minimum price without a store manager.`);
    }
    lines.push({ ...line, variantId: pack.variantId, name: pack.name, unitPricePaise: pack.pricePaise, taxRateBasisPoints: pack.taxRateBasisPoints, netPaise: net, taxPaise: includedTax(net, pack.taxRateBasisPoints) });
  }
  const grossPaise = lines.reduce((sum, line) => sum + line.unitPricePaise * line.quantity, 0);
  const discountPaise = lines.reduce((sum, line) => sum + line.discountPaise, 0);
  return { ok: true as const, lines, grossPaise, discountPaise, taxPaise: lines.reduce((sum, line) => sum + line.taxPaise, 0), totalPaise: grossPaise - discountPaise };
}

// ---------------------------------------------------------------- hold / resume

export async function holdBill(db: Exec, actor: Staff, input: { cart?: unknown; label?: unknown }): Promise<{ ok: true; billId: string } | Failure> {
  const shift = await myShift(db, actor);
  if (!shift) return fail(409, "no_shift", "Open a shift first.");
  const priced = await priceCart(db, actor, input.cart);
  if (!priced.ok) return priced;
  const [bill] = await db
    .insert(posBills)
    .values({
      clientKey: `hold-${randomBytes(12).toString("hex")}`,
      locationId: shift.location.id,
      counterId: shift.counter.id,
      shiftId: shift.shift.id,
      staffId: actor.id,
      status: "held",
      cart: priced.lines.map((line) => ({ sku: line.sku, quantity: line.quantity, discountPaise: line.discountPaise })),
      totalPaise: priced.totalPaise,
      holdLabel: typeof input.label === "string" ? input.label.trim().slice(0, 60) || null : null,
    })
    .returning({ id: posBills.id });
  return { ok: true, billId: bill.id };
}

export async function heldBills(db: Exec, actor: Staff) {
  const shift = await myShift(db, actor);
  if (!shift) return [];
  return db
    .select({ id: posBills.id, cart: posBills.cart, totalPaise: posBills.totalPaise, label: posBills.holdLabel, createdAt: posBills.createdAt })
    .from(posBills)
    .where(and(eq(posBills.shiftId, shift.shift.id), eq(posBills.status, "held")))
    .orderBy(asc(posBills.createdAt));
}

export async function voidHeldBill(db: Exec, actor: Staff, billId: string, reason: unknown): Promise<{ ok: true } | Failure> {
  const why = typeof reason === "string" ? reason.trim() : "";
  if (!why) return fail(400, "reason_required", "Say why the bill is voided.");
  const [bill] = await db.select().from(posBills).where(eq(posBills.id, billId)).limit(1);
  if (!bill || bill.status !== "held") return fail(404, "not_found", "No held bill with that id.");
  if (!canUseLocation(actor, bill.locationId)) return fail(403, "location_forbidden", "You are not assigned to that store.");
  if (!can(actor, "pos.manage") && (await myShift(db,actor))?.shift.id !== bill.shiftId) return fail(403, "forbidden", "This bill belongs to a different shift.");
  const updated = await db.update(posBills).set({ status: "voided", voidedAt: new Date(), voidReason: why }).where(and(eq(posBills.id, billId), eq(posBills.status, "held"))).returning({ id: posBills.id });
  if (!updated.length) return fail(409, "wrong_state", "That bill is no longer held.");
  await audit(db, { actor, action: "pos.bill_voided", entityType: "bill", entityId: billId, locationId: bill.locationId, reason: why });
  return { ok: true };
}

// ---------------------------------------------------------------- complete

type PaymentInput = { method: Method; amountPaise: number; tenderedPaise: number | null; reference: string | null; status: "confirmed" | "failed" | "pending" };

function parsePayments(raw: unknown): PaymentInput[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 10) return null;
  const out: PaymentInput[] = [];
  for (const item of raw) {
    const p = item as Record<string, unknown>;
    if (!(METHODS as readonly unknown[]).includes(p.method) || !Number.isInteger(p.amountPaise) || (p.amountPaise as number) <= 0) return null;
    const status = p.method === "cash" || p.method === "credit" ? "confirmed" : p.status;
    if (status !== "confirmed" && status !== "failed" && status !== "pending") return null;
    const tendered = p.method === "cash" && p.tenderedPaise != null ? p.tenderedPaise : null;
    if (tendered !== null && (!Number.isInteger(tendered) || (tendered as number) < (p.amountPaise as number))) return null;
    out.push({ method: p.method as Method, amountPaise: p.amountPaise as number, tenderedPaise: tendered as number | null, reference: typeof p.reference === "string" ? p.reference.trim().slice(0, 80) || null : null, status });
  }
  return out;
}

export type CompletedBill = { ok: true; invoiceNumber: string; orderReference: string; totalPaise: number; changePaise: number; replayed: boolean };

/**
 * Complete a sale. Body: { clientKey, cart, payments, heldBillId?, customerName?, customerPhone? }.
 * The same clientKey always returns the same bill.
 */
export async function completeBill(db: Exec, actor: Staff, input: Record<string, unknown>, now = new Date()): Promise<CompletedBill | Failure> {
  const clientKey = typeof input.clientKey === "string" ? input.clientKey.trim() : "";
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(clientKey)) return fail(400, "invalid_fields", "The till must send a client key (16–80 letters, digits, - or _).");
  const replay = async () => {
    const [done] = await db.select().from(posBills).where(eq(posBills.clientKey, clientKey)).limit(1);
    if (!done) return null;
    if (done.staffId !== actor.id || !canUseLocation(actor, done.locationId)) return fail(403, "forbidden", "This bill belongs to another cashier.");
    if (done.status !== "completed") return fail(409, "wrong_state", "That bill was not completed.");
    const [order] = await db.select({ reference: orders.reference }).from(orders).where(eq(orders.id, done.orderId!)).limit(1);
    const cash = await db.select().from(posPayments).where(and(eq(posPayments.billId, done.id), eq(posPayments.method, "cash")));
    return { ok: true as const, invoiceNumber: done.invoiceNumber!, orderReference: order.reference, totalPaise: done.totalPaise!, changePaise: cash.reduce((sum, p) => sum + ((p.tenderedPaise ?? p.amountPaise) - p.amountPaise), 0), replayed: true };
  };
  const earlier = await replay();
  if (earlier) return earlier;

  const payments = parsePayments(input.payments);
  if (!payments) return fail(400, "invalid_fields", "Each payment needs a method (cash, upi, card, credit) and an amount in paise; cash tendered cannot be less than the amount.");
  if (payments.some((p) => p.status === "pending")) return fail(409, "payment_pending", "Confirm the UPI or card payment has arrived (or mark it failed) before completing.");
  const counted = payments.filter((p) => p.status === "confirmed");
  const credit = counted.some((p) => p.method === "credit");
  if (credit && counted.length > 1) return fail(400, "invalid_fields", "A credit sale is the whole bill on credit; it cannot be split with other payments.");
  const customerName = typeof input.customerName === "string" ? input.customerName.trim().slice(0, 120) || null : null;
  const customerPhone = typeof input.customerPhone === "string" && input.customerPhone.trim() ? normalisePhone(input.customerPhone) : null;
  if (typeof input.customerPhone === "string" && input.customerPhone.trim() && !customerPhone) return fail(400, "invalid_fields", "Enter a valid 10-digit mobile number.");
  if (credit && (!customerName || !customerPhone)) return fail(400, "invalid_fields", "A credit sale needs the customer's name and mobile number.");
  if (credit && !can(actor, "pos.manage")) return fail(403, "forbidden", "Only a store manager can sell on credit.");

  try {
    return await db.transaction(async (tx) => {
      const shift = await myShift(tx, actor);
      if (!shift) throw new Abort(fail(409, "no_shift", "Open a shift first."));
      const priced = await priceCart(tx, actor, input.cart);
      if (!priced.ok) throw new Abort(priced);
      const paid = counted.reduce((sum, p) => sum + p.amountPaise, 0);
      if (paid !== priced.totalPaise) throw new Abort(fail(422, "amount_mismatch", `Payments add up to ₹${(paid / 100).toFixed(2)} but the bill is ₹${(priced.totalPaise / 100).toFixed(2)}.`));

      let tradeAccountId: string | null = null;
      if (credit) {
        const matches = await tx.select().from(tradeAccounts)
          .where(and(eq(tradeAccounts.active, true), eq(tradeAccounts.phone, customerPhone!)))
          .orderBy(asc(tradeAccounts.id)).limit(2).for("update");
        const account = matches[0];
        if (matches.length !== 1 || account.creditLimitPaise == null ||
            account.name.trim().toLowerCase() !== customerName!.trim().toLowerCase())
          throw new Abort(fail(409, "no_credit", "Use the registered name and unique mobile of an approved credit account."));
        if (await outstandingFor(tx, account.id) + paid > account.creditLimitPaise)
          throw new Abort(fail(409, "credit_limit", "This bill exceeds the available credit."));
        tradeAccountId = account.id;
      }
      // Stock: this store's shelf, released and in date, earliest expiry first. Rows are locked.
      const today = istDate(now);
      const pool = await shelf(tx, shift.location.id, { variantIds: priced.lines.map((line) => line.variantId), lock: true, sellableOn: today });
      const picks: Array<{ sku: string; lotId: string; quantity: number }> = [];
      for (const line of priced.lines) {
        let needed = line.quantity;
        for (const lot of pool) {
          if (needed === 0) break;
          if (lot.variantId !== line.variantId || lot.free <= 0) continue;
          const take = Math.min(lot.free, needed);
          lot.free -= take;
          needed -= take;
          picks.push({ sku: line.sku, lotId: lot.lotId, quantity: take });
        }
        if (needed > 0) throw new Abort(fail(409, "not_enough_stock", `Only ${line.quantity - needed} of ${line.name} on this store's shelf.`));
      }

      // Invoice number: next in sequence for this store and financial year.
      const fy = financialYear(today);
      const [sequence] = await tx
        .insert(invoiceSequences)
        .values({ locationId: shift.location.id, financialYear: fy, lastNumber: 1 })
        .onConflictDoUpdate({ target: [invoiceSequences.locationId, invoiceSequences.financialYear], set: { lastNumber: sql`${invoiceSequences.lastNumber} + 1` } })
        .returning({ lastNumber: invoiceSequences.lastNumber });
      const invoiceNumber = `${shift.location.invoicePrefix ?? shift.location.code}/${fy}/${String(sequence.lastNumber).padStart(5, "0")}`;

      const [order] = await tx
        .insert(orders)
        .values({
          reference: newOrderReference(),
          channel: "retail",
          externalOrderId: invoiceNumber,
          tradeAccountId,
          contactName: customerName,
          contactPhone: customerPhone,
          paymentStatus: credit ? "invoiced" : "paid",
          fulfilmentStatus: "delivered",
          fulfilmentSource: "counter",
          merchandiseGrossPaise: priced.grossPaise,
          discountPaise: priced.discountPaise,
          taxPaise: priced.taxPaise,
          grandTotalPaise: priced.totalPaise,
          saleDate: today,
          paidAt: credit ? null : now,
          locationId: shift.location.id,
          createdAt: now,
        })
        .returning();
      const costs = await tx.select().from(costVersions).where(inArray(costVersions.variantId, priced.lines.map((line) => line.variantId)));
      const costFor = (variantId: string) => costs.filter((row) => row.variantId === variantId && row.effectiveFrom <= today).sort((a, b) => b.version - a.version)[0]?.version ?? null;
      const insertedLines = await tx
        .insert(orderLines)
        .values(
          priced.lines.map((line) => ({
            orderId: order.id,
            variantId: line.variantId,
            sku: line.sku,
            name: line.name,
            quantity: line.quantity,
            unitPricePaise: line.unitPricePaise,
            discountPaise: line.discountPaise,
            taxPaise: line.taxPaise,
            costVersion: costFor(line.variantId),
          })),
        )
        .returning({ id: orderLines.id, sku: orderLines.sku });
      for (const pick of picks) {
        await tx.insert(stockMovements).values({ lotId: pick.lotId, kind: "dispatch", quantity: -pick.quantity, orderId: order.id, locationId: shift.location.id, actorStaffId: actor.id, reason: `Counter sale ${invoiceNumber}`, at: now });
        await tx.insert(orderLineLots).values({ orderLineId: insertedLines.find((line) => line.sku === pick.sku)!.id, lotId: pick.lotId, quantity: pick.quantity });
      }

      const heldId = typeof input.heldBillId === "string" ? input.heldBillId : null;
      const values = {
        clientKey,
        locationId: shift.location.id,
        counterId: shift.counter.id,
        shiftId: shift.shift.id,
        staffId: actor.id,
        status: "completed" as const,
        cart: priced.lines.map((line) => ({ sku: line.sku, quantity: line.quantity, discountPaise: line.discountPaise })),
        customerName,
        customerPhone,
        invoiceNumber,
        orderId: order.id,
        totalPaise: priced.totalPaise,
        completedAt: now,
      };
      let billId: string;
      if (heldId) {
        const resumed = await tx
          .update(posBills)
          .set(values)
          .where(and(eq(posBills.id, heldId), eq(posBills.status, "held"), eq(posBills.shiftId, shift.shift.id)))
          .returning({ id: posBills.id });
        if (!resumed.length) throw new Abort(fail(409, "wrong_state", "That held bill was already finished or voided."));
        billId = resumed[0].id;
      } else {
        billId = (await tx.insert(posBills).values(values).returning({ id: posBills.id }))[0].id;
      }
      await tx.insert(posPayments).values(payments.map((p) => ({ billId, method: p.method, amountPaise: p.amountPaise, tenderedPaise: p.tenderedPaise, status: p.status, reference: p.reference, confirmedBy: p.status === "confirmed" ? actor.id : null })));
      const cash = counted.filter((p) => p.method === "cash").reduce((sum, p) => sum + p.amountPaise, 0);
      if (cash) await tx.insert(cashMovements).values({ shiftId: shift.shift.id, kind: "sale", amountPaise: cash, billId, staffId: actor.id, at: now });

      // Ledger: money taken now, or a credit invoice to collect later. Income is recognised once, from the order.
      await tx.insert(financeEvents).values({
        kind: credit ? "credit_invoice" : "collection",
        reference: `pos:${invoiceNumber}`,
        effectiveDate: today,
        amountPaise: priced.totalPaise,
        orderId: order.id,
        channel: "retail",
        memo: `Counter ${shift.counter.code} ${counted.map((p) => p.method).join("+")}`,
        actorStaffId: actor.id,
      });
      await audit(tx, { actor, action: "pos.bill_completed", entityType: "bill", entityId: invoiceNumber, locationId: shift.location.id, after: { totalPaise: priced.totalPaise, payments: counted.map((p) => ({ method: p.method, amountPaise: p.amountPaise })) } });
      const change = counted.reduce((sum, p) => sum + ((p.tenderedPaise ?? p.amountPaise) - p.amountPaise), 0);
      return { ok: true as const, invoiceNumber, orderReference: order.reference, totalPaise: priced.totalPaise, changePaise: change, replayed: false };
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure;
    // Two requests with the same key at once: the loser returns the winner's bill.
    if (isUniqueViolation(error)) {
      const winner = await replay();
      if (winner) return winner;
    }
    throw error;
  }
}

// ---------------------------------------------------------------- receipts and returns

/** Everything a receipt needs. Never private prices or costs. */
export async function receipt(db: Exec, actor: Staff, invoiceNumber: string) {
  const [bill] = await db.select().from(posBills).where(eq(posBills.invoiceNumber, invoiceNumber)).limit(1);
  if (!bill || bill.status !== "completed" || !canUseLocation(actor, bill.locationId)) return null;
  if (!can(actor, "pos.manage") && (bill.staffId !== actor.id || !(await myCounters(db,actor)).some(c => c.id === bill.counterId))) return null;
  const [place] = await db.select().from(locations).where(eq(locations.id, bill.locationId)).limit(1);
  const [counter] = await db.select().from(billingCounters).where(eq(billingCounters.id, bill.counterId)).limit(1);
  const lines = await db
    .select({ sku: orderLines.sku, name: orderLines.name, quantity: orderLines.quantity, unitPricePaise: orderLines.unitPricePaise, discountPaise: orderLines.discountPaise, taxPaise: orderLines.taxPaise, hsnCode: variants.hsnCode, taxRateBasisPoints: variants.taxRateBasisPoints })
    .from(orderLines)
    .innerJoin(variants, eq(variants.id, orderLines.variantId))
    .where(eq(orderLines.orderId, bill.orderId!))
    .orderBy(asc(orderLines.name));
  const payments = await db.select({ method: posPayments.method, amountPaise: posPayments.amountPaise, tenderedPaise: posPayments.tenderedPaise, status: posPayments.status, reference: posPayments.reference }).from(posPayments).where(eq(posPayments.billId, bill.id));
  const returns = await db.select({ number: posReturns.number, amountPaise: posReturns.amountPaise, createdAt: posReturns.createdAt }).from(posReturns).where(eq(posReturns.billId, bill.id));
  return {
    invoiceNumber: bill.invoiceNumber!,
    at: bill.completedAt!,
    store: { name: place.name, address: [place.addressLine1, place.addressLine2, place.city, place.state, place.pin].filter(Boolean).join(", "), phone: place.phone, gstin: place.gstin },
    counter: counter.code,
    customer: { name: bill.customerName, phone: bill.customerPhone },
    lines,
    totalPaise: bill.totalPaise!,
    taxPaise: lines.reduce((sum, line) => sum + line.taxPaise, 0),
    payments,
    returns,
  };
}

/**
 * Take goods back against a completed bill (store manager). Body:
 * { lines: [{ sku, quantity, restock }], refundMethod, reason }.
 * The refund is each line's price after its discount, never more than was sold.
 */
export async function returnGoods(db: Exec, actor: Staff, invoiceNumber: string, input: Record<string, unknown>, now = new Date()): Promise<{ ok: true; number: string; amountPaise: number } | Failure> {
  if (!can(actor, "pos.manage")) return fail(403, "forbidden", "A store manager must approve returns.");
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) return fail(400, "reason_required", "Say why the goods came back.");
  const method = input.refundMethod;
  if (method !== "cash" && method !== "upi" && method !== "card") return fail(400, "invalid_fields", "Refund by cash, UPI or card.");
  const raw = Array.isArray(input.lines) ? (input.lines as Array<{ sku?: unknown; quantity?: unknown; restock?: unknown }>) : [];
  if (raw.length === 0 || raw.some((line) => typeof line.sku !== "string" || !Number.isInteger(line.quantity) || (line.quantity as number) < 1 || typeof line.restock !== "boolean")) {
    return fail(400, "invalid_fields", "Each line needs a SKU, a quantity and whether it goes back on the shelf.");
  }
  try {
    return await db.transaction(async (tx) => {
      const [bill] = await tx.select().from(posBills).where(eq(posBills.invoiceNumber, invoiceNumber)).for("update");
      if (!bill || bill.status !== "completed") return fail(404, "not_found", "No completed bill with that number.");
      if (!canUseLocation(actor, bill.locationId)) return fail(403, "location_forbidden", "You are not assigned to that store.");
      const shift = await myShift(tx, actor);
      if (!shift || shift.location.id !== bill.locationId) return fail(409, "no_shift", "Open a shift at this store to take a return.");
      const [order] = await tx.select().from(orders).where(eq(orders.id, bill.orderId!)).limit(1);
      if (order.paymentStatus !== "paid") return fail(409, "wrong_state", "Credit bills are settled through the customer's account, not a counter refund.");
      const sold = await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id));
      const earlier = await tx.select().from(posReturns).where(eq(posReturns.billId, bill.id));
      const returnedBefore = (sku: string) => earlier.flatMap((row) => row.lines as Array<{ sku: string; quantity: number }>).filter((line) => line.sku === sku).reduce((sum, line) => sum + line.quantity, 0);
      const lines: Array<{ sku: string; name: string; quantity: number; restock: boolean; amountPaise: number; line: (typeof sold)[number]; taxPaise: number }> = [];
      for (const item of raw) {
        const sku = (item.sku as string).trim().toUpperCase();
        const line = sold.find((row) => row.sku === sku);
        if (!line) return fail(400, "invalid_fields", `${sku} is not on this bill.`);
        const left = line.quantity - returnedBefore(sku);
        if ((item.quantity as number) > left) return fail(409, "over_return", `Only ${left} of ${line.name} can still be returned.`);
        // Same price per pack the customer paid, after the line discount.
        const perPack = (line.unitPricePaise * line.quantity - line.discountPaise) / line.quantity;
        const amountPaise = Math.round(perPack * (item.quantity as number));
        lines.push({ sku, name: line.name, quantity: item.quantity as number, restock: item.restock as boolean, amountPaise, line, taxPaise: Math.round((line.taxPaise * (item.quantity as number)) / line.quantity) });
      }
      const amountPaise = lines.reduce((sum, line) => sum + line.amountPaise, 0);
      if (method === "cash" && shift.shift.openingCashPaise + (await drawerCash(tx, shift.shift.id)) < amountPaise) return fail(409, "invalid_fields", "There is not enough cash in the drawer for this refund.");
      const number = `RT-${invoiceNumber}-${earlier.length + 1}`;
      const [ret] = await tx
        .insert(posReturns)
        .values({ number, billId: bill.id, shiftId: shift.shift.id, lines: lines.map(({ sku, quantity, restock, amountPaise: a }) => ({ sku, quantity, restock, amountPaise: a })), refundMethod: method, amountPaise, reason, staffId: actor.id, createdAt: now })
        .returning({ id: posReturns.id });
      for (const line of lines) {
        // Put packs back into the lots they came from (latest expiry first), or record them as discarded.
        const fromLots = await tx.select().from(orderLineLots).where(eq(orderLineLots.orderLineId, line.line.id));
        let left = line.quantity;
        for (const source of [...fromLots].reverse()) {
          if (left === 0) break;
          const back = Math.min(left, source.quantity);
          left -= back;
          if (line.restock) {
            await tx.insert(stockMovements).values({ lotId: source.lotId, kind: "return_restock", quantity: back, orderId: order.id, locationId: bill.locationId, actorStaffId: actor.id, reason: `Counter return ${number}`, at: now });
          }
          await tx.insert(orderReturns).values({ orderId: order.id, lotId: source.lotId, quantity: back, decision: line.restock ? "restock" : "discard", note: `${number}: ${reason}`, reviewedBy: actor.id, reviewedAt: now });
        }
      }
      await tx.insert(refunds).values({
        operationId: `posreturn:${number}`,
        orderId: order.id,
        merchandisePaise: amountPaise,
        taxPaise: lines.reduce((sum, line) => sum + line.taxPaise, 0),
        reason,
        stockReversed: lines.some((line) => line.restock),
        state: "completed",
        approvedBy: actor.id,
        createdAt: now,
        completedAt: now,
      });
      const allBack = sold.every((row) => returnedBefore(row.sku) + (lines.find((line) => line.sku === row.sku)?.quantity ?? 0) >= row.quantity);
      await tx.update(orders).set({ refundStatus: allBack ? "full" : "partial", ...(allBack ? { fulfilmentStatus: "returned" as const } : {}) }).where(eq(orders.id, order.id));
      await tx.insert(financeEvents).values({ kind: "refund", reference: `posreturn:${number}`, effectiveDate: istDate(now), amountPaise: -amountPaise, orderId: order.id, channel: "retail", memo: `Counter return ${number} (${method})`, actorStaffId: actor.id, reason });
      if (method === "cash") await tx.insert(cashMovements).values({ shiftId: shift.shift.id, kind: "refund", amountPaise: -amountPaise, billId: bill.id, reason, staffId: actor.id, at: now });
      await audit(tx, { actor, action: "pos.return", entityType: "bill", entityId: invoiceNumber, locationId: bill.locationId, reason, after: { number, amountPaise, method, lines: lines.map(({ sku, quantity, restock }) => ({ sku, quantity, restock })) } });
      return { ok: true as const, number, amountPaise, returnId: ret.id };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "wrong_state", "Another return on this bill was saved at the same moment. Reload and try again.");
    throw error;
  }
}

// ---------------------------------------------------------------- settlement

/**
 * One store's day: bills, takings by method, returns and each shift's cash
 * count. Uses the India calendar day.
 */
export async function daySettlement(db: Exec, actor: Staff, locationId: string, day: string) {
  if (!canUseLocation(actor, locationId)) return fail(403, "location_forbidden", "You are not assigned to that store.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return fail(400, "invalid_fields", "Give a date as YYYY-MM-DD.");
  const start = new Date(`${day}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 86_400_000);
  const bills = await db
    .select({ id: posBills.id, invoiceNumber: posBills.invoiceNumber, totalPaise: posBills.totalPaise, completedAt: posBills.completedAt })
    .from(posBills)
    .where(and(eq(posBills.locationId, locationId), eq(posBills.status, "completed"), gte(posBills.completedAt, start), sql`${posBills.completedAt} < ${end}`));
  const payments = bills.length ? await db.select().from(posPayments).where(and(inArray(posPayments.billId, bills.map((bill) => bill.id)), eq(posPayments.status, "confirmed"))) : [];
  const returns = await db
    .select({ amountPaise: posReturns.amountPaise, method: posReturns.refundMethod })
    .from(posReturns)
    .innerJoin(posBills, eq(posBills.id, posReturns.billId))
    .where(and(eq(posBills.locationId, locationId), gte(posReturns.createdAt, start), sql`${posReturns.createdAt} < ${end}`));
  const shifts = await db.select().from(posShifts).where(and(eq(posShifts.locationId, locationId), gte(posShifts.openedAt, start), sql`${posShifts.openedAt} < ${end}`)).orderBy(asc(posShifts.openedAt));
  const byMethod = Object.fromEntries(METHODS.map((method) => [method, payments.filter((p) => p.method === method).reduce((sum, p) => sum + p.amountPaise, 0)]));
  const refundsByMethod = Object.fromEntries(["cash", "upi", "card"].map((method) => [method, returns.filter((row) => row.method === method).reduce((sum, row) => sum + row.amountPaise, 0)]));
  return {
    ok: true as const,
    day,
    bills: bills.length,
    salesPaise: bills.reduce((sum, bill) => sum + (bill.totalPaise ?? 0), 0),
    byMethod,
    returnsPaise: returns.reduce((sum, row) => sum + row.amountPaise, 0),
    refundsByMethod,
    shifts: shifts.map((shift) => ({
      id: shift.id,
      status: shift.status,
      openedAt: shift.openedAt,
      closedAt: shift.closedAt,
      openingCashPaise: shift.openingCashPaise,
      expectedCashPaise: shift.expectedCashPaise,
      countedCashPaise: shift.countedCashPaise,
      differencePaise: shift.countedCashPaise == null || shift.expectedCashPaise == null ? null : shift.countedCashPaise - shift.expectedCashPaise,
      note: shift.closeNote,
    })),
  };
}

/** Counters the person may open a shift at. */
export async function myCounters(db: Exec, actor: Staff) {
  const rows = await db
    .select({ id: billingCounters.id, code: billingCounters.code, name: billingCounters.name, locationId: locations.id, locationName: locations.name, locationCode: locations.code })
    .from(billingCounters)
    .innerJoin(locations, eq(locations.id, billingCounters.locationId))
    .where(and(eq(billingCounters.active, true), eq(locations.active, true), eq(locations.kind, "store")))
    .orderBy(asc(locations.code), asc(billingCounters.code));
  const local = rows.filter((row) => canUseLocation(actor, row.locationId));
  if (actor.locationScope === "all" || can(actor, "pos.manage")) return local;
  if (actor.counterId) return local.filter(row => row.id === actor.counterId);
  // Compatibility for stores with exactly one active till.
  return local.filter(row => local.filter(other => other.locationId === row.locationId).length === 1);
}
