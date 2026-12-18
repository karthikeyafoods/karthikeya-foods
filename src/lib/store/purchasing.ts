/**
 * Suppliers, purchase orders, goods receipts (GRN), supplier invoices,
 * payments and debit notes (returns).
 *
 * - A purchase order is drafted, then approved; goods can be received
 *   against it (partly or fully) or without one. Every receipt line becomes
 *   a material lot awaiting quality release.
 * - Supplier invoices are recorded once per supplier invoice number.
 *   Payments and debit notes are append-only entries; a mistake is reversed
 *   by an opposite entry, never edited. A payment also writes a
 *   `supplier_payment` row to the money ledger, so cash reports see it.
 * - Returning goods to a supplier takes them out of the material lot and
 *   records a debit note.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { randomBytes, randomUUID } from "node:crypto";
import { audit } from "../audit";
import type { StaffIdentity } from "../auth/staff";
import {
  financeEvents,
  goodsReceipts,
  materialLots,
  materialMovements,
  materials,
  purchaseOrderLines,
  purchaseOrders,
  supplierEntries,
  supplierInvoices,
  suppliers,
} from "../db/schema";
import { Abort, fail, isUniqueViolation, istDate, normaliseEmail, type Exec, type Failure } from "./common";
import { receiveMaterialLot } from "./production";

type Staff = StaffIdentity;
const CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const GSTIN_RE = /^[0-9]{2}[A-Z0-9]{13}$/;
const clean = (value: unknown, max = 200) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
const upper = (value: unknown) => (typeof value === "string" ? value.trim().toUpperCase() : "");
const whole = (value: unknown, min = 0) => Number.isInteger(value) && (value as number) >= min;
const stamp = (prefix: string) => `${prefix}-${istDate().replace(/-/g, "")}-${randomBytes(2).toString("hex").toUpperCase()}`;

// ---------------------------------------------------------------- suppliers

export async function saveSupplier(db: Exec, actor: Staff, input: Record<string, unknown>, options: { create: boolean }): Promise<{ ok: true; code: string } | Failure> {
  const supplierCode = upper(input.code);
  if (!CODE_RE.test(supplierCode)) return fail(400, "invalid_fields", "A supplier code is 2 to 30 capital letters, digits or hyphens.");
  const values: Partial<typeof suppliers.$inferInsert> = {};
  if (options.create || input.name !== undefined) {
    const name = clean(input.name, 120);
    if (!name) return fail(400, "invalid_fields", "Give the supplier a name.");
    values.name = name;
  }
  if (input.gstin !== undefined) {
    const gstin = upper(input.gstin) || null;
    if (gstin && !GSTIN_RE.test(gstin)) return fail(400, "invalid_fields", "A GSTIN is 15 characters, starting with the 2-digit state code.");
    values.gstin = gstin;
  }
  if (input.email !== undefined) {
    const email = input.email ? normaliseEmail(input.email) : null;
    if (input.email && !email) return fail(400, "invalid_fields", "Enter a valid email address.");
    values.email = email;
  }
  if (input.phone !== undefined) values.phone = clean(input.phone, 20);
  if (input.address !== undefined) values.address = clean(input.address, 300);
  if (input.paymentTermsDays !== undefined) {
    if (input.paymentTermsDays !== null && (!whole(input.paymentTermsDays) || (input.paymentTermsDays as number) > 365)) return fail(400, "invalid_fields", "Payment terms are 0 to 365 days.");
    values.paymentTermsDays = input.paymentTermsDays as number | null;
  }
  if (typeof input.active === "boolean") values.active = input.active;
  if (options.create) {
    try {
      await db.insert(suppliers).values({ ...values, code: supplierCode, name: values.name!, createdBy: actor.id });
    } catch (error) {
      if (isUniqueViolation(error)) return fail(409, "duplicate_code", "That supplier code is already in use.");
      throw error;
    }
    await audit(db, { actor, action: "supplier.created", entityType: "supplier", entityId: supplierCode, after: values });
    return { ok: true, code: supplierCode };
  }
  const [row] = await db.select().from(suppliers).where(eq(suppliers.code, supplierCode)).limit(1);
  if (!row) return fail(404, "not_found", "No supplier with that code.");
  await db.update(suppliers).set(values).where(eq(suppliers.id, row.id));
  await audit(db, { actor, action: "supplier.updated", entityType: "supplier", entityId: supplierCode, before: row, after: values });
  return { ok: true, code: supplierCode };
}

async function supplierByCode(db: Exec, value: unknown) {
  const [row] = await db.select().from(suppliers).where(eq(suppliers.code, upper(value))).limit(1);
  return row ?? null;
}

/** Suppliers with what is owed to each (invoices − payments − debit notes). */
export async function listSuppliers(db: Exec) {
  const rows = await db.select().from(suppliers).orderBy(asc(suppliers.name));
  const invoiced = await db
    .select({ supplierId: supplierInvoices.supplierId, total: sql<number>`coalesce(sum(${supplierInvoices.totalPaise}), 0)::int` })
    .from(supplierInvoices)
    .where(sql`${supplierInvoices.status} <> 'cancelled'`)
    .groupBy(supplierInvoices.supplierId);
  const settled = await db
    .select({ supplierId: supplierEntries.supplierId, total: sql<number>`coalesce(sum(${supplierEntries.amountPaise}), 0)::int` })
    .from(supplierEntries)
    .groupBy(supplierEntries.supplierId);
  return rows.map((row) => {
    const owed = (invoiced.find((item) => item.supplierId === row.id)?.total ?? 0) - (settled.find((item) => item.supplierId === row.id)?.total ?? 0);
    return { ...row, owedPaise: owed };
  });
}

// ---------------------------------------------------------------- purchase orders

/** Body: { supplierCode, expectedOn?, note?, lines: [{ materialCode, quantity, linePaise, gstBp? }] } */
export async function createPurchaseOrder(db: Exec, actor: Staff, input: Record<string, unknown>): Promise<{ ok: true; number: string } | Failure> {
  const supplier = await supplierByCode(db, input.supplierCode);
  if (!supplier || !supplier.active) return fail(404, "not_found", "Choose an active supplier.");
  const raw = Array.isArray(input.lines) ? (input.lines as Array<Record<string, unknown>>) : [];
  if (raw.length === 0 || raw.length > 100) return fail(400, "invalid_fields", "A purchase order has 1 to 100 lines.");
  if (raw.some((line) => !whole(line.quantity, 1) || !whole(line.linePaise) || (line.gstBp != null && (!whole(line.gstBp) || (line.gstBp as number) > 2800)))) {
    return fail(400, "invalid_fields", "Each line needs a quantity, a line price in whole paise (before GST), and an optional GST rate in basis points.");
  }
  if (input.expectedOn != null && (typeof input.expectedOn !== "string" || !DATE_RE.test(input.expectedOn))) return fail(400, "invalid_fields", "Expected date is YYYY-MM-DD.");
  const codes = raw.map((line) => upper(line.materialCode));
  const found = await db.select().from(materials).where(inArray(materials.code, codes));
  const missing = codes.filter((c) => !found.some((row) => row.code === c));
  if (missing.length) return fail(404, "not_found", `Unknown material: ${missing.join(", ")}.`);
  const number = stamp("PO");
  await db.transaction(async (tx) => {
    const [po] = await tx.insert(purchaseOrders).values({ number, supplierId: supplier.id, expectedOn: (input.expectedOn as string | undefined) ?? null, note: clean(input.note, 500), createdBy: actor.id }).returning({ id: purchaseOrders.id });
    await tx.insert(purchaseOrderLines).values(
      raw.map((line, index) => ({ purchaseOrderId: po.id, materialId: found.find((row) => row.code === codes[index])!.id, quantity: line.quantity as number, linePaise: line.linePaise as number, gstBp: (line.gstBp as number | undefined) ?? null })),
    );
    await audit(tx, { actor, action: "purchase_order.created", entityType: "purchase_order", entityId: number, after: { supplier: supplier.code, lines: raw.length } });
  });
  return { ok: true, number };
}

export async function decidePurchaseOrder(db: Exec, actor: Staff, number: string, input: { action?: unknown; reason?: unknown }): Promise<{ ok: true; status: string } | Failure> {
  const reason = clean(input.reason, 300);
  if (input.action !== "approve" && input.action !== "cancel") return fail(400, "invalid_fields", "Choose approve or cancel.");
  if (input.action === "cancel" && !reason) return fail(400, "reason_required", "Say why the order is cancelled.");
  return db.transaction(async (tx) => {
    const [po] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.number, upper(number))).for("update");
    if (!po) return fail(404, "not_found", "No purchase order with that number.");
    if (input.action === "approve" && po.status !== "draft") return fail(409, "wrong_state", "Only a draft can be approved.");
    if (input.action === "cancel" && po.status !== "draft" && po.status !== "approved") return fail(409, "wrong_state", "Goods have arrived on this order; it cannot be cancelled.");
    const status = input.action === "approve" ? "approved" : "cancelled";
    await tx.update(purchaseOrders).set(input.action === "approve" ? { status, approvedBy: actor.id, approvedAt: new Date() } : { status, closeReason: reason }).where(eq(purchaseOrders.id, po.id));
    await audit(tx, { actor, action: `purchase_order.${status}`, entityType: "purchase_order", entityId: po.number, reason: reason ?? undefined });
    return { ok: true as const, status };
  });
}

export async function listPurchaseOrders(db: Exec, limit = 200) {
  const rows = await db.select({ po: purchaseOrders, supplier: suppliers.name, supplierCode: suppliers.code }).from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).orderBy(desc(purchaseOrders.createdAt)).limit(limit);
  const lines = rows.length
    ? await db
        .select({ id: purchaseOrderLines.id, poId: purchaseOrderLines.purchaseOrderId, materialCode: materials.code, material: materials.name, unit: materials.unit, quantity: purchaseOrderLines.quantity, receivedQuantity: purchaseOrderLines.receivedQuantity, linePaise: purchaseOrderLines.linePaise, gstBp: purchaseOrderLines.gstBp })
        .from(purchaseOrderLines)
        .innerJoin(materials, eq(materials.id, purchaseOrderLines.materialId))
        .where(inArray(purchaseOrderLines.purchaseOrderId, rows.map((row) => row.po.id)))
    : [];
  return rows.map(({ po, supplier, supplierCode }) => {
    const mine = lines
      .filter((line) => line.poId === po.id)
      .map((line) => ({ id: line.id, materialCode: line.materialCode, material: line.material, unit: line.unit, quantity: line.quantity, receivedQuantity: line.receivedQuantity, linePaise: line.linePaise, gstBp: line.gstBp }));
    return {
      number: po.number,
      status: po.status,
      supplier,
      supplierCode,
      expectedOn: po.expectedOn,
      note: po.note,
      createdAt: po.createdAt,
      closeReason: po.closeReason,
      lines: mine,
      totalPaise: mine.reduce((sum, line) => sum + line.linePaise + Math.round((line.linePaise * (line.gstBp ?? 0)) / 10_000), 0),
    };
  });
}

// ---------------------------------------------------------------- goods receipts

/**
 * Receive goods. Body: { supplierCode, purchaseOrderNumber?, receivedOn?, supplierChallan?, note?,
 *   lines: [{ materialCode, quantity, lotCode, bestBefore?, costPaise? }] }.
 * Against an order, the cost defaults to the order's price for that quantity. Every line becomes a lot awaiting quality release.
 */
export async function receiveGoods(db: Exec, actor: Staff, input: Record<string, unknown>): Promise<{ ok: true; number: string; lots: string[] } | Failure> {
  const supplier = await supplierByCode(db, input.supplierCode);
  if (!supplier) return fail(404, "not_found", "Choose a supplier.");
  const raw = Array.isArray(input.lines) ? (input.lines as Array<Record<string, unknown>>) : [];
  if (raw.length === 0 || raw.length > 100) return fail(400, "invalid_fields", "A receipt has 1 to 100 lines.");
  const receivedOn = typeof input.receivedOn === "string" && DATE_RE.test(input.receivedOn) ? input.receivedOn : istDate();
  const number = stamp("GRN");
  try {
    return await db.transaction(async (tx) => {
      let po: typeof purchaseOrders.$inferSelect | null = null;
      let poLines: Array<typeof purchaseOrderLines.$inferSelect & { materialCode: string }> = [];
      if (input.purchaseOrderNumber) {
        [po] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.number, upper(input.purchaseOrderNumber))).for("update");
        if (!po || po.supplierId !== supplier.id) throw new Abort(fail(404, "not_found", "No purchase order with that number for this supplier."));
        if (po.status !== "approved" && po.status !== "partly_received") throw new Abort(fail(409, "wrong_state", po.status === "draft" ? "Approve the purchase order first." : `This order is ${po.status.replace("_", " ")}.`));
        poLines = (await tx.select({ line: purchaseOrderLines, materialCode: materials.code }).from(purchaseOrderLines).innerJoin(materials, eq(materials.id, purchaseOrderLines.materialId)).where(eq(purchaseOrderLines.purchaseOrderId, po.id))).map((row) => ({ ...row.line, materialCode: row.materialCode }));
      }
      const [grn] = await tx
        .insert(goodsReceipts)
        .values({ number, supplierId: supplier.id, purchaseOrderId: po?.id ?? null, receivedOn, supplierChallan: clean(input.supplierChallan, 80), note: clean(input.note, 500), createdBy: actor.id })
        .returning({ id: goodsReceipts.id });
      const made: string[] = [];
      for (const line of raw) {
        const poLine = poLines.find((row) => row.materialCode === upper(line.materialCode)) ?? null;
        if (po && !poLine) throw new Abort(fail(400, "invalid_fields", `${String(line.materialCode)} is not on purchase order ${po.number}.`));
        let cost = line.costPaise;
        if ((cost === undefined || cost === null) && poLine && whole(line.quantity, 1)) cost = Math.round((poLine.linePaise * (line.quantity as number)) / poLine.quantity);
        const result = await receiveMaterialLot(tx, actor, { ...line, costPaise: cost ?? null, receivedOn }, { supplierId: supplier.id, goodsReceiptId: grn.id, purchaseOrderLineId: poLine?.id ?? null });
        if (!result.ok) throw new Abort(result);
        made.push(result.lotCode);
        if (poLine) {
          poLine.receivedQuantity += line.quantity as number;
          await tx.update(purchaseOrderLines).set({ receivedQuantity: poLine.receivedQuantity }).where(eq(purchaseOrderLines.id, poLine.id));
        }
      }
      if (po) {
        const complete = poLines.every((line) => line.receivedQuantity >= line.quantity);
        await tx.update(purchaseOrders).set({ status: complete ? "received" : "partly_received" }).where(eq(purchaseOrders.id, po.id));
      }
      await audit(tx, { actor, action: "goods.received", entityType: "goods_receipt", entityId: number, after: { supplier: supplier.code, purchaseOrder: po?.number ?? null, lots: made } });
      return { ok: true as const, number, lots: made };
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure;
    throw error;
  }
}

/** Send goods back to a supplier: out of the lot, with a debit note for the value. Body: { lotCode, quantity, amountPaise, reason } */
export async function returnToSupplier(db: Exec, actor: Staff, input: Record<string, unknown>): Promise<{ ok: true; reference: string } | Failure> {
  const reason = clean(input.reason, 300);
  if (!reason) return fail(400, "reason_required", "Say why the goods are going back.");
  if (!whole(input.quantity, 1) || !whole(input.amountPaise, 1)) return fail(400, "invalid_fields", "Enter the quantity going back and the value of the debit note in whole paise.");
  return db.transaction(async (tx) => {
    const [lot] = await tx
      .select({ id: materialLots.id, lotCode: materialLots.lotCode, supplierId: materialLots.supplierId, onHand: sql<number>`coalesce((select sum(mm.quantity) from material_movements mm where mm.material_lot_id = "material_lots"."id"), 0)::int` })
      .from(materialLots)
      .where(eq(materialLots.lotCode, upper(input.lotCode)))
      .for("update");
    if (!lot) return fail(404, "not_found", "No material lot with that code.");
    if (!lot.supplierId) return fail(409, "invalid_fields", "This lot has no supplier on record.");
    if ((input.quantity as number) > lot.onHand) return fail(409, "not_enough_stock", `Only ${lot.onHand} left in this lot.`);
    const reference = `debit:${randomUUID()}`;
    await tx.insert(materialMovements).values({ materialLotId: lot.id, kind: "supplier_return", quantity: -(input.quantity as number), reason, actorStaffId: actor.id });
    await tx.insert(supplierEntries).values({ reference, supplierId: lot.supplierId, kind: "debit_note", amountPaise: input.amountPaise as number, effectiveDate: istDate(), memo: `Returned ${input.quantity} from ${lot.lotCode}: ${reason}`, actorStaffId: actor.id });
    await audit(tx, { actor, action: "supplier.goods_returned", entityType: "material_lot", entityId: lot.lotCode, reason, after: { quantity: input.quantity, amountPaise: input.amountPaise } });
    return { ok: true as const, reference };
  });
}

// ---------------------------------------------------------------- invoices and payments

/** Body: { supplierCode, invoiceNumber, invoiceDate, dueDate?, taxablePaise, taxPaise, goodsReceiptNumber?, note? } */
export async function recordSupplierInvoice(db: Exec, actor: Staff, input: Record<string, unknown>): Promise<{ ok: true } | Failure> {
  const supplier = await supplierByCode(db, input.supplierCode);
  if (!supplier) return fail(404, "not_found", "Choose a supplier.");
  const invoiceNumber = clean(input.invoiceNumber, 60);
  if (!invoiceNumber) return fail(400, "invalid_fields", "Enter the supplier's invoice number.");
  if (typeof input.invoiceDate !== "string" || !DATE_RE.test(input.invoiceDate)) return fail(400, "invalid_fields", "Invoice date is YYYY-MM-DD.");
  if (!whole(input.taxablePaise) || !whole(input.taxPaise ?? 0)) return fail(400, "invalid_fields", "Taxable value and GST are whole paise.");
  let dueDate = typeof input.dueDate === "string" && DATE_RE.test(input.dueDate) ? input.dueDate : null;
  if (!dueDate && supplier.paymentTermsDays != null) dueDate = istDate(new Date(`${input.invoiceDate}T12:00:00+05:30`).getTime() + supplier.paymentTermsDays * 86_400_000);
  let grnId: string | null = null;
  if (input.goodsReceiptNumber) {
    const [grn] = await db.select().from(goodsReceipts).where(eq(goodsReceipts.number, upper(input.goodsReceiptNumber))).limit(1);
    if (!grn || grn.supplierId !== supplier.id) return fail(404, "not_found", "No goods receipt with that number for this supplier.");
    grnId = grn.id;
  }
  const taxable = input.taxablePaise as number;
  const tax = (input.taxPaise as number | undefined) ?? 0;
  try {
    await db.insert(supplierInvoices).values({ supplierId: supplier.id, invoiceNumber, invoiceDate: input.invoiceDate, dueDate, goodsReceiptId: grnId, taxablePaise: taxable, taxPaise: tax, totalPaise: taxable + tax, note: clean(input.note, 500), createdBy: actor.id });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "duplicate_reference", "That invoice number is already recorded for this supplier.");
    throw error;
  }
  await audit(db, { actor, action: "supplier_invoice.recorded", entityType: "supplier", entityId: `${supplier.code}/${invoiceNumber}`, after: { taxable, tax, dueDate } });
  return { ok: true };
}

/**
 * Pay a supplier. Body: { supplierCode, amountPaise, paidOn, method, reference, invoiceNumber? }.
 * The reference (UTR, cheque number) makes it safe to send twice.
 */
export async function paySupplier(db: Exec, actor: Staff, input: Record<string, unknown>): Promise<{ ok: true; replayed: boolean } | Failure> {
  const supplier = await supplierByCode(db, input.supplierCode);
  if (!supplier) return fail(404, "not_found", "Choose a supplier.");
  if (!whole(input.amountPaise, 1)) return fail(400, "invalid_fields", "Amount is whole paise, more than zero.");
  if (typeof input.paidOn !== "string" || !DATE_RE.test(input.paidOn)) return fail(400, "invalid_fields", "Paid-on is YYYY-MM-DD.");
  const given = clean(input.reference, 80);
  if (!given || !/^[A-Za-z0-9_./:-]{3,80}$/.test(given)) return fail(400, "invalid_fields", "Enter the UTR, cheque or receipt reference (3 to 80 letters, digits or - _ . / :).");
  const method = clean(input.method, 20) ?? "bank";
  const reference = `supplier-pay:${supplier.code}:${given}`;
  let invoiceId: string | null = null;
  if (input.invoiceNumber) {
    const [invoice] = await db.select().from(supplierInvoices).where(and(eq(supplierInvoices.supplierId, supplier.id), eq(supplierInvoices.invoiceNumber, String(input.invoiceNumber).trim()))).limit(1);
    if (!invoice) return fail(404, "not_found", "No invoice with that number for this supplier.");
    invoiceId = invoice.id;
  }
  const [existing] = await db.select().from(supplierEntries).where(eq(supplierEntries.reference, reference)).limit(1);
  if (existing) {
    if (existing.amountPaise !== input.amountPaise) return fail(409, "duplicate_reference", "That reference is already recorded with a different amount.");
    return { ok: true, replayed: true };
  }
  try {
    await db.transaction(async (tx) => {
      await tx.insert(supplierEntries).values({ reference, supplierId: supplier.id, supplierInvoiceId: invoiceId, kind: "payment", amountPaise: input.amountPaise as number, effectiveDate: input.paidOn as string, method, memo: clean(input.memo, 300), actorStaffId: actor.id });
      await tx.insert(financeEvents).values({ kind: "supplier_payment", reference, effectiveDate: input.paidOn as string, amountPaise: -(input.amountPaise as number), memo: `Paid ${supplier.name} (${method})`, actorStaffId: actor.id });
      if (invoiceId) {
        const [invoice] = await tx.select().from(supplierInvoices).where(eq(supplierInvoices.id, invoiceId));
        const [{ paid }] = await tx.select({ paid: sql<number>`coalesce(sum(${supplierEntries.amountPaise}), 0)::int` }).from(supplierEntries).where(eq(supplierEntries.supplierInvoiceId, invoiceId));
        if (paid >= invoice.totalPaise) await tx.update(supplierInvoices).set({ status: "paid" }).where(eq(supplierInvoices.id, invoiceId));
      }
      await audit(tx, { actor, action: "supplier.paid", entityType: "supplier", entityId: supplier.code, after: { amountPaise: input.amountPaise, paidOn: input.paidOn, method, reference: given } });
    });
  } catch (error) {
    if (isUniqueViolation(error)) return paySupplier(db, actor, input);
    throw error;
  }
  return { ok: true, replayed: false };
}

/** Reverse a payment or debit note with an opposite entry (and, for a payment, an opposite ledger row). */
export async function reverseSupplierEntry(db: Exec, actor: Staff, reference: string, reason: unknown): Promise<{ ok: true } | Failure> {
  const why = clean(reason, 300);
  if (!why) return fail(400, "reason_required", "Say why it is reversed.");
  return db.transaction(async (tx) => {
    const [entry] = await tx.select().from(supplierEntries).where(eq(supplierEntries.reference, reference)).for("update");
    if (!entry) return fail(404, "not_found", "No supplier entry with that reference.");
    if (entry.reversalOf) return fail(409, "not_reversible", "This entry is itself a reversal.");
    const [already] = await tx.select().from(supplierEntries).where(eq(supplierEntries.reversalOf, entry.id)).limit(1);
    if (already) return fail(409, "already_reversed", "This entry was already reversed.");
    const reversal = `${entry.reference}:reversal`;
    await tx.insert(supplierEntries).values({ reference: reversal, supplierId: entry.supplierId, supplierInvoiceId: entry.supplierInvoiceId, kind: entry.kind, amountPaise: -entry.amountPaise, effectiveDate: istDate(), memo: `Reversal: ${why}`, reversalOf: entry.id, actorStaffId: actor.id });
    if (entry.kind === "payment") {
      const [ledger] = await tx.select().from(financeEvents).where(eq(financeEvents.reference, entry.reference)).limit(1);
      if (ledger) await tx.insert(financeEvents).values({ kind: "supplier_payment", reference: reversal, effectiveDate: istDate(), amountPaise: -ledger.amountPaise, memo: `Reversal: ${why}`, reversalOf: ledger.id, actorStaffId: actor.id, reason: why });
      if (entry.supplierInvoiceId) await tx.update(supplierInvoices).set({ status: "open" }).where(and(eq(supplierInvoices.id, entry.supplierInvoiceId), eq(supplierInvoices.status, "paid")));
    }
    await audit(tx, { actor, action: "supplier.entry_reversed", entityType: "supplier_entry", entityId: entry.reference, reason: why });
    return { ok: true as const };
  });
}

/** A supplier's statement: invoices, payments, debit notes and the running balance owed, oldest first. */
export async function supplierStatement(db: Exec, supplierCode: string) {
  const supplier = await supplierByCode(db, supplierCode);
  if (!supplier) return null;
  const invoices = await db.select().from(supplierInvoices).where(eq(supplierInvoices.supplierId, supplier.id));
  const entries = await db.select().from(supplierEntries).where(eq(supplierEntries.supplierId, supplier.id));
  const rows = [
    ...invoices.filter((row) => row.status !== "cancelled").map((row) => ({ date: row.invoiceDate, kind: "invoice" as const, reference: row.invoiceNumber, amountPaise: row.totalPaise, dueDate: row.dueDate, memo: row.note })),
    ...entries.map((row) => ({ date: row.effectiveDate, kind: row.kind, reference: row.reference, amountPaise: -row.amountPaise, dueDate: null, memo: row.memo })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "invoice" ? -1 : 1));
  let balance = 0;
  const today = istDate();
  const lines = rows.map((row) => ({ ...row, balancePaise: (balance += row.amountPaise) }));
  const overdue = invoices.filter((row) => row.status === "open" && row.dueDate && row.dueDate < today).map((row) => ({ invoiceNumber: row.invoiceNumber, dueDate: row.dueDate, totalPaise: row.totalPaise }));
  return { supplier: { code: supplier.code, name: supplier.name, gstin: supplier.gstin, paymentTermsDays: supplier.paymentTermsDays }, lines, balancePaise: balance, overdue };
}
