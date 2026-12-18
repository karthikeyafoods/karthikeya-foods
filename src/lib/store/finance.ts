/**
 * Finance records (sign-off: Finance; Finance and audit; Reporting and
 * reconciliation).
 *
 * The money ledger (`finance_events`) is append-only. Sign convention:
 * money arriving is positive (captures, collections, bank receipts, payouts
 * landing from the gateway), money leaving is negative (refunds, gateway
 * fees, spend). Mistakes are corrected with a reversal row that points at
 * the original; rows are never edited, except for the payout and bank-match
 * links, which are themselves audited.
 */
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, max, sql } from "drizzle-orm";
import { audit } from "../audit";
import type { Actor } from "../catalogue-store";
import type { Db } from "../db";
import { costVersions, financeDiscrepancies, financeEvents, locations, orders, shipments, staffUsers, variants } from "../db/schema";
import { Abort, fail, isUniqueViolation, type Exec, type Failure } from "./common";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const REF_RE = /^[A-Za-z0-9][A-Za-z0-9_./:-]{2,79}$/;

type Event = typeof financeEvents.$inferSelect;

const isPaise = (value: unknown, { allowZero = false } = {}) => Number.isInteger(value) && (value as number) >= (allowZero ? 0 : 1);
const cleanRef = (value: unknown) => (typeof value === "string" && REF_RE.test(value.trim()) ? value.trim() : null);
const cleanDate = (value: unknown) => (typeof value === "string" && DATE_RE.test(value) && !Number.isNaN(Date.parse(value)) ? value : null);
const cleanText = (value: unknown, max = 300) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);

async function eventByReference(db: Exec, reference: string): Promise<Event | null> {
  const [row] = await db.select().from(financeEvents).where(eq(financeEvents.reference, reference)).limit(1);
  return row ?? null;
}

/** True when a reversal row already cancels this event. */
async function isReversed(db: Exec, event: Event): Promise<boolean> {
  const [row] = await db.select({ id: financeEvents.id }).from(financeEvents).where(eq(financeEvents.reversalOf, event.id)).limit(1);
  return Boolean(row);
}

// ---------------------------------------------------------------- product costs

/** Finance records a unit cost for a pack from a date. Orders snapshot the version in force when they are placed. */
export async function setUnitCost(
  db: Db,
  actor: Actor,
  input: { sku?: unknown; unitCostPaise?: unknown; effectiveFrom?: unknown },
): Promise<{ ok: true; version: number } | Failure> {
  const effectiveFrom = cleanDate(input.effectiveFrom);
  if (typeof input.sku !== "string" || !isPaise(input.unitCostPaise, { allowZero: true }) || !effectiveFrom) {
    return fail(400, "invalid_fields", "A cost needs a SKU, a unit cost in whole paise and an effective date (YYYY-MM-DD).");
  }
  const [variant] = await db.select({ id: variants.id }).from(variants).where(eq(variants.sku, input.sku.trim().toUpperCase())).limit(1);
  if (!variant) return fail(404, "not_found", "No pack with that SKU.");
  try {
    return await db.transaction(async (tx) => {
      const [{ latest }] = await tx.select({ latest: max(costVersions.version) }).from(costVersions).where(eq(costVersions.variantId, variant.id));
      const version = (latest ?? 0) + 1;
      await tx.insert(costVersions).values({ variantId: variant.id, version, unitCostPaise: input.unitCostPaise as number, effectiveFrom, createdBy: actor.id });
      await audit(tx, { actor, action: "cost.recorded", entityType: "variant", entityId: input.sku as string, after: { version, unitCostPaise: input.unitCostPaise, effectiveFrom } });
      return { ok: true as const, version };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "conflict", "Someone saved a cost at the same moment. Try again.");
    throw error;
  }
}

export async function listCosts(db: Exec) {
  return db
    .select({ sku: variants.sku, version: costVersions.version, unitCostPaise: costVersions.unitCostPaise, effectiveFrom: costVersions.effectiveFrom, by: staffUsers.name, createdAt: costVersions.createdAt })
    .from(costVersions)
    .innerJoin(variants, eq(variants.id, costVersions.variantId))
    .leftJoin(staffUsers, eq(staffUsers.id, costVersions.createdBy))
    .orderBy(asc(variants.sku), desc(costVersions.version));
}

// ---------------------------------------------------------------- parcel costs

/** Courier and packing cost for an order's parcel. Either can be entered later, when the courier bills. */
export async function setShipmentCosts(
  db: Db,
  actor: Actor,
  reference: string,
  input: { courierCostPaise?: unknown; packagingCostPaise?: unknown },
): Promise<{ ok: true } | Failure> {
  const next: { courierCostPaise?: number; packagingCostPaise?: number } = {};
  for (const key of ["courierCostPaise", "packagingCostPaise"] as const) {
    if (input[key] === undefined || input[key] === null || input[key] === "") continue;
    if (!isPaise(input[key], { allowZero: true })) return fail(400, "invalid_fields", "Costs are whole paise, 0 or more.");
    next[key] = input[key] as number;
  }
  if (Object.keys(next).length === 0) return fail(400, "invalid_fields", "Enter the courier cost, the packing cost, or both.");
  const [order] = await db.select({ id: orders.id, reference: orders.reference }).from(orders).where(eq(orders.reference, reference.trim().toUpperCase())).limit(1);
  if (!order) return fail(404, "not_found", "No order with that number.");
  const [shipment] = await db.select().from(shipments).where(eq(shipments.orderId, order.id)).limit(1);
  if (!shipment) return fail(409, "not_dispatched", "This order has no parcel yet. Costs are entered at or after dispatch.");
  await db.transaction(async (tx) => {
    await tx.update(shipments).set(next).where(eq(shipments.id, shipment.id));
    await audit(tx, {
      actor,
      action: "order.parcel_costs",
      entityType: "order",
      entityId: order.reference,
      before: { courierCostPaise: shipment.courierCostPaise, packagingCostPaise: shipment.packagingCostPaise },
      after: next,
    });
  });
  return { ok: true };
}

// ---------------------------------------------------------------- trade invoices and collections

async function invoiceBalance(db: Exec, orderId: string) {
  const rows = await db.select().from(financeEvents).where(and(eq(financeEvents.orderId, orderId), inArray(financeEvents.kind, ["credit_invoice", "collection"])));
  const invoiced = rows.filter((row) => row.kind === "credit_invoice").reduce((sum, row) => sum + row.amountPaise, 0);
  const collected = rows.filter((row) => row.kind === "collection").reduce((sum, row) => sum + row.amountPaise, 0);
  return { invoiced, collected, outstanding: invoiced - collected };
}

/** A payment received against a credit (trade) invoice. Records cash only; the sale was recognised when the invoice was posted. */
export async function recordCollection(
  db: Db,
  actor: Actor,
  reference: string,
  input: { amountPaise?: unknown; effectiveDate?: unknown; receiptReference?: unknown; memo?: unknown },
): Promise<{ ok: true; replayed: boolean; outstandingPaise: number } | Failure> {
  const receipt = cleanRef(input.receiptReference);
  const effectiveDate = cleanDate(input.effectiveDate);
  if (!isPaise(input.amountPaise) || !effectiveDate || !receipt) {
    return fail(400, "invalid_fields", "A collection needs an amount in whole paise, a date (YYYY-MM-DD) and the receipt or UTR reference.");
  }
  const ledgerRef = `collection:${receipt}`;
  try {
    return await db.transaction(async (tx) => {
      const [order] = await tx.select().from(orders).where(eq(orders.reference, reference.trim().toUpperCase())).for("update");
      if (!order) throw new Abort(fail(404, "not_found", "No order with that number."));
      const existing = await eventByReference(tx, ledgerRef);
      if (existing) {
        if (existing.orderId !== order.id || existing.amountPaise !== input.amountPaise) {
          throw new Abort(fail(409, "duplicate_reference", "That receipt reference is already recorded for a different payment."));
        }
        return { ok: true as const, replayed: true, outstandingPaise: (await invoiceBalance(tx, order.id)).outstanding };
      }
      const balance = await invoiceBalance(tx, order.id);
      if (balance.invoiced === 0) throw new Abort(fail(409, "no_invoice", "This order has no credit invoice to collect against."));
      if ((input.amountPaise as number) > balance.outstanding) {
        throw new Abort(fail(422, "exceeds_balance", `Only ${balance.outstanding} paise is outstanding on this invoice.`, { outstandingPaise: balance.outstanding }));
      }
      await tx.insert(financeEvents).values({
        kind: "collection",
        reference: ledgerRef,
        effectiveDate,
        amountPaise: input.amountPaise as number,
        orderId: order.id,
        channel: order.channel,
        memo: cleanText(input.memo) ?? `Collection on ${order.reference}`,
        actorStaffId: actor.id,
      });
      const outstandingPaise = balance.outstanding - (input.amountPaise as number);
      if (outstandingPaise === 0) {
        await tx.update(orders).set({ paymentStatus: "paid", paidAt: new Date(`${effectiveDate}T12:00:00+05:30`) }).where(eq(orders.id, order.id));
      }
      await audit(tx, { actor, action: "invoice.collected", entityType: "order", entityId: order.reference, after: { amountPaise: input.amountPaise, effectiveDate, receipt, outstandingPaise } });
      return { ok: true as const, replayed: false, outstandingPaise };
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure;
    if (isUniqueViolation(error)) return recordCollection(db, actor, reference, input);
    throw error;
  }
}

/** Trade invoices with money still owed, oldest first. */
export async function openInvoices(db: Exec) {
  const rows = await db
    .select({
      reference: orders.reference,
      channel: orders.channel,
      customer: orders.contactName,
      externalOrderId: orders.externalOrderId,
      invoicedOn: sql<string>`min(case when ${financeEvents.kind} = 'credit_invoice' then ${financeEvents.effectiveDate} end)`,
      invoiced: sql<number>`coalesce(sum(case when ${financeEvents.kind} = 'credit_invoice' then ${financeEvents.amountPaise} end), 0)::int`,
      collected: sql<number>`coalesce(sum(case when ${financeEvents.kind} = 'collection' then ${financeEvents.amountPaise} end), 0)::int`,
    })
    .from(financeEvents)
    .innerJoin(orders, eq(orders.id, financeEvents.orderId))
    .where(inArray(financeEvents.kind, ["credit_invoice", "collection"]))
    .groupBy(orders.reference, orders.channel, orders.contactName, orders.externalOrderId);
  return rows
    .map((row) => ({ ...row, outstanding: row.invoiced - row.collected }))
    .filter((row) => row.invoiced > 0 && row.outstanding !== 0)
    .sort((a, b) => a.invoicedOn.localeCompare(b.invoicedOn));
}

// ---------------------------------------------------------------- gateway payouts

type PayoutLine = { type: "capture" | "refund" | "fee"; providerId: string; amountPaise: number };

function parsePayoutLines(raw: unknown): PayoutLine[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 2000) return null;
  const lines: PayoutLine[] = [];
  for (const item of raw) {
    const line = (item ?? {}) as Record<string, unknown>;
    const providerId = cleanRef(line.providerId);
    if (!["capture", "refund", "fee"].includes(line.type as string) || !providerId || !isPaise(line.amountPaise, { allowZero: line.type === "fee" })) return null;
    lines.push({ type: line.type as PayoutLine["type"], providerId, amountPaise: line.amountPaise as number });
  }
  return lines;
}

/**
 * A settlement from the payment gateway: which captures and refunds it
 * covers, the fee on each payment, and what landed. The lines must add up
 * to the payout amount, and no capture or refund can be in two payouts.
 */
export async function recordPayout(
  db: Db,
  actor: Actor,
  input: { reference?: unknown; effectiveDate?: unknown; amountPaise?: unknown; lines?: unknown },
): Promise<{ ok: true; replayed: boolean } | Failure> {
  const reference = cleanRef(input.reference);
  const effectiveDate = cleanDate(input.effectiveDate);
  const lines = parsePayoutLines(input.lines);
  if (!reference || !effectiveDate || !Number.isInteger(input.amountPaise) || !lines) {
    return fail(400, "invalid_fields", "A payout needs the gateway's settlement reference, a date, the amount in paise, and lines of { type: capture | refund | fee, providerId, amountPaise }.");
  }
  const amount = input.amountPaise as number;
  const payoutRef = `payout:${reference}`;
  try {
    return await db.transaction(async (tx) => {
      const existing = await eventByReference(tx, payoutRef);
      if (existing) {
        if (existing.amountPaise !== amount) throw new Abort(fail(409, "duplicate_reference", "That settlement reference is already recorded with a different amount."));
        return { ok: true as const, replayed: true };
      }
      const problems: string[] = [];
      const links: Event[] = [];
      const fees: Array<{ line: PayoutLine; capture: Event }> = [];
      let expected = 0;
      for (const line of lines) {
        const ledgerRef = line.type === "refund" ? `refund:${line.providerId}` : `capture:${line.providerId}`;
        const [event] = await tx.select().from(financeEvents).where(eq(financeEvents.reference, ledgerRef)).for("update");
        if (!event) {
          problems.push(`${line.type} ${line.providerId}: not in the ledger`);
          continue;
        }
        if (line.type === "fee") {
          if (fees.some((fee) => fee.capture.id === event.id)) problems.push(`fee ${line.providerId}: listed twice`);
          else if (await liveFee(tx, line.providerId)) problems.push(`fee ${line.providerId}: already recorded in another payout`);
          else fees.push({ line, capture: event });
          expected -= line.amountPaise;
          continue;
        }
        if (Math.abs(event.amountPaise) !== line.amountPaise) problems.push(`${line.type} ${line.providerId}: ledger has ${Math.abs(event.amountPaise)} paise, payout says ${line.amountPaise}`);
        if (event.payoutReference) problems.push(`${line.type} ${line.providerId}: already in payout ${event.payoutReference}`);
        if (links.some((link) => link.id === event.id)) problems.push(`${line.type} ${line.providerId}: listed twice`);
        links.push(event);
        expected += event.amountPaise;
      }
      if (problems.length) throw new Abort(fail(422, "invalid_lines", "Some payout lines do not match the ledger. Nothing was saved.", problems.map((reason) => ({ reason }))));
      if (expected !== amount) {
        throw new Abort(fail(422, "does_not_balance", `The lines add up to ${expected} paise but the payout is ${amount} paise.`, { expectedPaise: expected, differencePaise: amount - expected }));
      }
      for (const link of links) await tx.update(financeEvents).set({ payoutReference: reference }).where(eq(financeEvents.id, link.id));
      for (const { line, capture } of fees) {
        if (line.amountPaise === 0) continue;
        await tx.insert(financeEvents).values({
          kind: "gateway_fee",
          reference: `fee:${line.providerId}:${reference}`,
          effectiveDate,
          amountPaise: -line.amountPaise,
          orderId: capture.orderId,
          payoutReference: reference,
          channel: capture.channel,
          memo: `Gateway fee on ${line.providerId}`,
          actorStaffId: actor.id,
        });
      }
      await tx.insert(financeEvents).values({ kind: "payout", reference: payoutRef, effectiveDate, amountPaise: amount, payoutReference: reference, memo: `Gateway payout ${reference}`, actorStaffId: actor.id });
      await audit(tx, { actor, action: "payout.recorded", entityType: "payout", entityId: reference, after: { amountPaise: amount, effectiveDate, lines: lines.length } });
      return { ok: true as const, replayed: false };
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure;
    if (isUniqueViolation(error)) return recordPayout(db, actor, input);
    throw error;
  }
}

/** A gateway fee for this payment that has not been reversed. */
async function liveFee(db: Exec, paymentId: string): Promise<boolean> {
  const fees = await db.select().from(financeEvents).where(and(eq(financeEvents.kind, "gateway_fee"), sql`${financeEvents.reference} like ${`fee:${paymentId}:%`}`));
  const reversedIds = new Set(fees.map((fee) => fee.reversalOf).filter((id): id is number => id != null));
  return fees.some((fee) => fee.reversalOf == null && !reversedIds.has(fee.id));
}

// ---------------------------------------------------------------- bank deposits

export async function recordBankReceipt(
  db: Db,
  actor: Actor,
  input: { reference?: unknown; effectiveDate?: unknown; amountPaise?: unknown; memo?: unknown },
): Promise<{ ok: true; replayed: boolean } | Failure> {
  const reference = cleanRef(input.reference);
  const effectiveDate = cleanDate(input.effectiveDate);
  if (!reference || !effectiveDate || !isPaise(input.amountPaise)) {
    return fail(400, "invalid_fields", "A bank deposit needs the bank's reference (UTR), a date and the amount in whole paise.");
  }
  const ledgerRef = `bank:${reference}`;
  const existing = await eventByReference(db, ledgerRef);
  if (existing) {
    return existing.amountPaise === input.amountPaise ? { ok: true, replayed: true } : fail(409, "duplicate_reference", "That bank reference is already recorded with a different amount.");
  }
  try {
    await db.transaction(async (tx) => {
      await tx.insert(financeEvents).values({ kind: "bank_receipt", reference: ledgerRef, effectiveDate, amountPaise: input.amountPaise as number, memo: cleanText(input.memo) ?? "Bank deposit", actorStaffId: actor.id });
      await audit(tx, { actor, action: "bank.recorded", entityType: "bank_receipt", entityId: reference, after: { amountPaise: input.amountPaise, effectiveDate } });
    });
  } catch (error) {
    if (isUniqueViolation(error)) return recordBankReceipt(db, actor, input);
    throw error;
  }
  return { ok: true, replayed: false };
}

/**
 * Match a bank deposit to a gateway payout. Equal amounts link them; a
 * difference opens a discrepancy for someone to investigate instead.
 */
export async function matchDeposit(
  db: Db,
  actor: Actor,
  input: { bankReference?: unknown; payoutReference?: unknown },
): Promise<{ ok: true } | Failure> {
  const bankRef = cleanRef(input.bankReference);
  const payoutRef = cleanRef(input.payoutReference);
  if (!bankRef || !payoutRef) return fail(400, "invalid_fields", "Give the bank reference and the payout reference.");
  try {
    return await db.transaction(async (tx) => {
      const [bank] = await tx.select().from(financeEvents).where(eq(financeEvents.reference, `bank:${bankRef}`)).for("update");
      const payout = await eventByReference(tx, `payout:${payoutRef}`);
      if (!bank || !payout) throw new Abort(fail(404, "not_found", !bank ? "No bank deposit with that reference." : "No payout with that reference."));
      if (bank.payoutReference) throw new Abort(fail(409, "already_matched", `This deposit is already matched to payout ${bank.payoutReference}.`));
      if (await isReversed(tx, bank)) throw new Abort(fail(409, "reversed", "This deposit was reversed."));
      if (await isReversed(tx, payout)) throw new Abort(fail(409, "reversed", "This payout was reversed."));
      const [other] = await tx
        .select({ reference: financeEvents.reference })
        .from(financeEvents)
        .where(and(eq(financeEvents.kind, "bank_receipt"), eq(financeEvents.payoutReference, payoutRef)))
        .limit(1);
      if (other) throw new Abort(fail(409, "already_matched", `Payout ${payoutRef} is already matched to ${other.reference}.`));
      if (bank.amountPaise !== payout.amountPaise) {
        const difference = bank.amountPaise - payout.amountPaise;
        const [created] = await tx
          .insert(financeDiscrepancies)
          .values({
            subject: `bank:${bankRef}`,
            differencePaise: difference,
            description: `Deposit ${bankRef} (${bank.amountPaise} paise) does not equal payout ${payoutRef} (${payout.amountPaise} paise).`,
            createdBy: actor.id,
          })
          .returning({ id: financeDiscrepancies.id });
        await audit(tx, { actor, action: "discrepancy.opened", entityType: "discrepancy", entityId: created.id, after: { bankRef, payoutRef, difference } });
        // The discrepancy must survive the refusal, so this transaction commits; the caller still gets a refusal.
        return fail(409, "amount_mismatch", `The deposit differs from the payout by ${difference} paise. A discrepancy was opened to investigate.`, { discrepancyId: created.id, differencePaise: difference });
      }
      await tx.update(financeEvents).set({ payoutReference: payoutRef }).where(eq(financeEvents.id, bank.id));
      await audit(tx, { actor, action: "bank.matched", entityType: "bank_receipt", entityId: bankRef, after: { payoutRef } });
      return { ok: true as const };
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure;
    throw error;
  }
}

export async function unmatchDeposit(db: Db, actor: Actor, bankReference: string, reason: unknown): Promise<{ ok: true } | Failure> {
  const why = cleanText(reason);
  if (!why) return fail(400, "reason_required", "Say why the match is wrong.");
  const bank = await eventByReference(db, `bank:${bankReference}`);
  if (!bank?.payoutReference) return fail(404, "not_found", "No matched deposit with that reference.");
  await db.transaction(async (tx) => {
    await tx.update(financeEvents).set({ payoutReference: null }).where(eq(financeEvents.id, bank.id));
    await audit(tx, { actor, action: "bank.unmatched", entityType: "bank_receipt", entityId: bankReference, reason: why, before: { payoutRef: bank.payoutReference } });
  });
  return { ok: true };
}

// ---------------------------------------------------------------- discrepancies

export async function openDiscrepancy(
  db: Db,
  actor: Actor,
  input: { subject?: unknown; differencePaise?: unknown; description?: unknown; assignedTo?: unknown },
): Promise<{ ok: true; id: string } | Failure> {
  const subject = cleanText(input.subject, 120);
  const description = cleanText(input.description, 1000);
  if (!subject || !description || !Number.isInteger(input.differencePaise)) return fail(400, "invalid_fields", "Say what it is about, the difference in paise and what looks wrong.");
  const assignee = typeof input.assignedTo === "string" && input.assignedTo ? input.assignedTo : null;
  if (assignee && !(await isActiveStaff(db, assignee))) return fail(400, "invalid_fields", "Assign it to an active team member.");
  const [row] = await db
    .insert(financeDiscrepancies)
    .values({ subject, description, differencePaise: input.differencePaise as number, assignedTo: assignee, createdBy: actor.id })
    .returning({ id: financeDiscrepancies.id });
  await audit(db, { actor, action: "discrepancy.opened", entityType: "discrepancy", entityId: row.id, after: { subject, differencePaise: input.differencePaise, assignedTo: assignee } });
  return { ok: true, id: row.id };
}

async function isActiveStaff(db: Exec, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return false;
  const [row] = await db.select({ id: staffUsers.id }).from(staffUsers).where(and(eq(staffUsers.id, id), isNull(staffUsers.disabledAt))).limit(1);
  return Boolean(row);
}

export async function updateDiscrepancy(
  db: Db,
  actor: Actor,
  id: string,
  input: { assignedTo?: unknown; resolution?: unknown },
): Promise<{ ok: true } | Failure> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return fail(404, "not_found", "No such discrepancy.");
  const [row] = await db.select().from(financeDiscrepancies).where(eq(financeDiscrepancies.id, id)).limit(1);
  if (!row) return fail(404, "not_found", "No such discrepancy.");
  if (row.status === "resolved") return fail(409, "resolved", "This discrepancy is already resolved.");
  const next: Partial<typeof financeDiscrepancies.$inferInsert> = {};
  if (input.assignedTo !== undefined) {
    if (input.assignedTo !== null && (typeof input.assignedTo !== "string" || !(await isActiveStaff(db, input.assignedTo)))) return fail(400, "invalid_fields", "Assign it to an active team member.");
    next.assignedTo = input.assignedTo as string | null;
  }
  if (input.resolution !== undefined) {
    const resolution = cleanText(input.resolution, 1000);
    if (!resolution) return fail(400, "reason_required", "Say how it was resolved.");
    Object.assign(next, { status: "resolved" as const, resolution, resolvedBy: actor.id, resolvedAt: new Date() });
  }
  if (Object.keys(next).length === 0) return fail(400, "invalid_fields", "Nothing to change.");
  await db.update(financeDiscrepancies).set(next).where(eq(financeDiscrepancies.id, id));
  await audit(db, { actor, action: next.status ? "discrepancy.resolved" : "discrepancy.assigned", entityType: "discrepancy", entityId: id, after: next });
  return { ok: true };
}

export async function listDiscrepancies(db: Exec) {
  const rows = await db.select().from(financeDiscrepancies).orderBy(asc(financeDiscrepancies.status), desc(financeDiscrepancies.createdAt));
  const people = await db.select({ id: staffUsers.id, name: staffUsers.name }).from(staffUsers);
  const name = (id: string | null) => people.find((person) => person.id === id)?.name ?? null;
  return rows.map((row) => ({ ...row, assignedName: name(row.assignedTo), createdByName: name(row.createdBy), resolvedByName: name(row.resolvedBy) }));
}

// ---------------------------------------------------------------- spend and corrections

/** Expense headings. Generic bookkeeping headings, not business facts; "other" needs a note. */
export const EXPENSE_CATEGORIES = {
  rent: "Rent",
  salaries: "Salaries and wages",
  utilities: "Power, gas and water",
  transport: "Transport and fuel",
  repairs: "Repairs and maintenance",
  professional_fees: "Professional fees",
  licences: "Licences, registrations and fees",
  bank_charges: "Bank charges",
  office: "Office, phone and internet",
  software: "Software and subscriptions",
  other: "Other",
} as const;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;

/** Dated marketing spend (by campaign) or another expense (with a category and, optionally, a store). */
export async function recordSpend(
  db: Db,
  actor: Actor,
  input: { kind?: unknown; reference?: unknown; effectiveDate?: unknown; amountPaise?: unknown; campaignId?: unknown; memo?: unknown; category?: unknown; locationCode?: unknown },
): Promise<{ ok: true; reference: string } | Failure> {
  const kind = input.kind === "expense" ? "expense" : "marketing_spend";
  const effectiveDate = cleanDate(input.effectiveDate);
  const campaign = cleanText(input.campaignId, 80);
  if (!effectiveDate || !isPaise(input.amountPaise)) return fail(400, "invalid_fields", "Spend needs a date and an amount in whole paise.");
  if (kind === "marketing_spend" && !campaign) return fail(400, "invalid_fields", "Marketing spend needs the campaign tag it belongs to.");
  let category: string | null = null;
  let locationId: string | null = null;
  if (kind === "expense") {
    // Older callers sent no category; they keep working as "other" with their memo.
    category = input.category === undefined ? "other" : typeof input.category === "string" && input.category in EXPENSE_CATEGORIES ? input.category : null;
    if (!category) return fail(400, "invalid_fields", `Category must be one of: ${Object.keys(EXPENSE_CATEGORIES).join(", ")}.`);
    if (category === "other" && input.category !== undefined && !cleanText(input.memo)) return fail(400, "invalid_fields", "Say what an \"other\" expense was for.");
    if (input.locationCode !== undefined && input.locationCode !== null && input.locationCode !== "") {
      const [place] = typeof input.locationCode === "string" ? await db.select({ id: locations.id }).from(locations).where(eq(locations.code, input.locationCode.trim().toUpperCase())).limit(1) : [];
      if (!place) return fail(404, "not_found", "No store with that code.");
      locationId = place.id;
    }
  }
  const given = input.reference === undefined || input.reference === "" ? null : cleanRef(input.reference);
  if (input.reference && !given) return fail(400, "invalid_fields", "References use letters, numbers and - _ . / : (3 to 80 characters).");
  const reference = `${kind === "expense" ? "expense" : "spend"}:${given ?? randomUUID()}`;
  if (await eventByReference(db, reference)) return fail(409, "duplicate_reference", "That reference is already recorded.");
  await db.transaction(async (tx) => {
    await tx.insert(financeEvents).values({ kind, reference, effectiveDate, amountPaise: -(input.amountPaise as number), memo: campaign ?? cleanText(input.memo) ?? "Expense", actorStaffId: actor.id, category, locationId });
    await audit(tx, { actor, action: `${kind}.recorded`, entityType: "finance_event", entityId: reference, locationId: locationId ?? undefined, after: { amountPaise: input.amountPaise, effectiveDate, campaign, category } });
  });
  return { ok: true, reference };
}

const REVERSIBLE = new Set<Event["kind"]>(["collection", "payout", "bank_receipt", "expense", "marketing_spend"]);

/**
 * Cancel a manually entered ledger row with an opposite row that points at it.
 * Reversing a payout also frees its captures and refunds and reverses its fees.
 * Captures and refunds come from the gateway and are not reversed here.
 */
export async function reverseEvent(db: Db, actor: Actor, input: { reference?: unknown; reason?: unknown }): Promise<{ ok: true } | Failure> {
  const reason = cleanText(input.reason);
  if (typeof input.reference !== "string" || !reason) return fail(400, "invalid_fields", "Give the ledger reference and the reason for the correction.");
  try {
    return await db.transaction(async (tx) => {
      const [event] = await tx.select().from(financeEvents).where(eq(financeEvents.reference, input.reference as string)).for("update");
      if (!event) throw new Abort(fail(404, "not_found", "No ledger entry with that reference."));
      if (!REVERSIBLE.has(event.kind) || event.reversalOf != null) throw new Abort(fail(409, "not_reversible", "Only manually entered collections, payouts, deposits and spend can be reversed here."));
      if (await isReversed(tx, event)) throw new Abort(fail(409, "already_reversed", "This entry is already reversed."));
      if (event.kind === "bank_receipt" && event.payoutReference) throw new Abort(fail(409, "matched", "Unmatch this deposit from its payout first."));
      const reverse = async (row: Event) =>
        tx.insert(financeEvents).values({
          kind: row.kind,
          reference: `${row.reference}:reversal`,
          effectiveDate: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
          amountPaise: -row.amountPaise,
          orderId: row.orderId,
          channel: row.channel,
          memo: `Reversal of ${row.reference}`,
          category: row.category,
          locationId: row.locationId,
          reversalOf: row.id,
          actorStaffId: actor.id,
          reason,
        });
      if (event.kind === "payout") {
        const [matched] = await tx.select({ reference: financeEvents.reference }).from(financeEvents).where(and(eq(financeEvents.kind, "bank_receipt"), eq(financeEvents.payoutReference, event.payoutReference!))).limit(1);
        if (matched) throw new Abort(fail(409, "matched", `Unmatch ${matched.reference} from this payout first.`));
        const fees = await tx.select().from(financeEvents).where(and(eq(financeEvents.kind, "gateway_fee"), eq(financeEvents.payoutReference, event.payoutReference!)));
        for (const fee of fees) await reverse(fee);
        await tx
          .update(financeEvents)
          .set({ payoutReference: null })
          .where(and(inArray(financeEvents.kind, ["capture", "refund"]), eq(financeEvents.payoutReference, event.payoutReference!)));
      }
      await reverse(event);
      if (event.kind === "collection" && event.orderId) {
        await tx.update(orders).set({ paymentStatus: "invoiced", paidAt: null }).where(and(eq(orders.id, event.orderId), eq(orders.paymentStatus, "paid")));
      }
      await audit(tx, { actor, action: "ledger.reversed", entityType: "finance_event", entityId: event.reference, reason, before: { amountPaise: event.amountPaise } });
      return { ok: true as const };
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure;
    throw error;
  }
}

// ---------------------------------------------------------------- views

/**
 * Expenses in a period (reversals net them off), with totals by category and
 * by store. Store-scoped staff see only their stores' expenses.
 */
export async function listExpenses(db: Exec, filters: { from: string; to: string; category?: string | null; locationCode?: string | null }, scope: { all: boolean; locationIds: string[] }) {
  const places = await db.select({ id: locations.id, code: locations.code, name: locations.name }).from(locations);
  const place = (id: string | null) => places.find((row) => row.id === id) ?? null;
  const wanted = filters.locationCode ? (places.find((row) => row.code === filters.locationCode!.toUpperCase())?.id ?? "none") : null;
  const rows = await db.select().from(financeEvents).where(eq(financeEvents.kind, "expense")).orderBy(desc(financeEvents.effectiveDate), desc(financeEvents.id));
  const reversedIds = new Set(rows.map((row) => row.reversalOf).filter((id): id is number => id != null));
  const people = await db.select({ id: staffUsers.id, name: staffUsers.name }).from(staffUsers);
  const visible = rows.filter(
    (row) =>
      row.effectiveDate >= filters.from &&
      row.effectiveDate <= filters.to &&
      (!filters.category || (row.category ?? "other") === filters.category) &&
      (!wanted || row.locationId === wanted) &&
      (scope.all || (row.locationId != null && scope.locationIds.includes(row.locationId))),
  );
  const byCategory: Record<string, number> = {};
  const byStore: Record<string, number> = {};
  for (const row of visible) {
    const key = row.category ?? "other";
    byCategory[key] = (byCategory[key] ?? 0) - row.amountPaise;
    const store = place(row.locationId)?.code ?? "COMPANY";
    byStore[store] = (byStore[store] ?? 0) - row.amountPaise;
  }
  return {
    categories: EXPENSE_CATEGORIES,
    totalPaise: visible.reduce((sum, row) => sum - row.amountPaise, 0),
    byCategory,
    byStore,
    expenses: visible.map((row) => ({
      reference: row.reference,
      date: row.effectiveDate,
      category: row.category ?? "other",
      store: place(row.locationId)?.name ?? null,
      amountPaise: -row.amountPaise,
      memo: row.memo,
      reversal: row.reversalOf != null,
      reversed: reversedIds.has(row.id),
      by: people.find((person) => person.id === row.actorStaffId)?.name ?? null,
    })),
  };
}

/** Payouts with what they cover and whether a bank deposit matches them. */
export async function listPayouts(db: Exec) {
  const payouts = await db.select().from(financeEvents).where(and(eq(financeEvents.kind, "payout"), isNull(financeEvents.reversalOf))).orderBy(desc(financeEvents.effectiveDate));
  const reversed = new Set(
    (await db.select({ of: financeEvents.reversalOf }).from(financeEvents).where(eq(financeEvents.kind, "payout"))).map((row) => row.of).filter((id): id is number => id != null),
  );
  const deposits = await db.select().from(financeEvents).where(eq(financeEvents.kind, "bank_receipt"));
  return payouts.map((payout) => ({
    reference: payout.payoutReference!,
    effectiveDate: payout.effectiveDate,
    amountPaise: payout.amountPaise,
    reversed: reversed.has(payout.id),
    deposit: deposits.find((deposit) => deposit.payoutReference === payout.payoutReference)?.reference.replace(/^bank:/, "") ?? null,
  }));
}

export async function listDeposits(db: Exec) {
  const rows = await db.select().from(financeEvents).where(eq(financeEvents.kind, "bank_receipt")).orderBy(desc(financeEvents.effectiveDate));
  const reversed = new Set(rows.map((row) => row.reversalOf).filter((id): id is number => id != null));
  return rows
    .filter((row) => row.reversalOf == null)
    .map((row) => ({ reference: row.reference.replace(/^bank:/, ""), effectiveDate: row.effectiveDate, amountPaise: row.amountPaise, memo: row.memo, payoutReference: row.payoutReference, reversed: reversed.has(row.id) }));
}

/** Deposit → payout → captures, refunds and fees → orders. */
export async function payoutDetail(db: Exec, reference: string) {
  const [payout] = await db.select().from(financeEvents).where(eq(financeEvents.reference, `payout:${reference}`)).limit(1);
  if (!payout) return null;
  const items = await db
    .select({ event: financeEvents, order: orders.reference })
    .from(financeEvents)
    .leftJoin(orders, eq(orders.id, financeEvents.orderId))
    .where(and(eq(financeEvents.payoutReference, reference), inArray(financeEvents.kind, ["capture", "refund", "gateway_fee"])))
    .orderBy(asc(financeEvents.id));
  const [deposit] = await db.select().from(financeEvents).where(and(eq(financeEvents.kind, "bank_receipt"), eq(financeEvents.payoutReference, reference))).limit(1);
  return {
    payout: { reference, effectiveDate: payout.effectiveDate, amountPaise: payout.amountPaise },
    deposit: deposit ? { reference: deposit.reference.replace(/^bank:/, ""), effectiveDate: deposit.effectiveDate, amountPaise: deposit.amountPaise } : null,
    items: items.map(({ event, order }) => ({ kind: event.kind, reference: event.reference, effectiveDate: event.effectiveDate, amountPaise: event.amountPaise, order })),
  };
}

/** Captures and refunds not yet in any payout: the gateway still holds this money. */
export async function unsettled(db: Exec) {
  return db
    .select({ kind: financeEvents.kind, reference: financeEvents.reference, effectiveDate: financeEvents.effectiveDate, amountPaise: financeEvents.amountPaise, order: orders.reference })
    .from(financeEvents)
    .leftJoin(orders, eq(orders.id, financeEvents.orderId))
    .where(and(inArray(financeEvents.kind, ["capture", "refund"]), isNull(financeEvents.payoutReference)))
    .orderBy(asc(financeEvents.effectiveDate));
}

export async function recentLedger(db: Exec, limit = 100) {
  return db
    .select({ event: financeEvents, order: orders.reference, by: staffUsers.name })
    .from(financeEvents)
    .leftJoin(orders, eq(orders.id, financeEvents.orderId))
    .leftJoin(staffUsers, eq(staffUsers.id, financeEvents.actorStaffId))
    .orderBy(desc(financeEvents.id))
    .limit(limit);
}
