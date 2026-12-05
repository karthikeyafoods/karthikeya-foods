/**
 * Phone, WhatsApp, retail and wholesale sales (sign-off: Channel sales,
 * POST /api/admin/imports).
 *
 * - One row per order line; rows with the same channel and external order id
 *   make one order. Each order commits on its own, all or nothing.
 * - A channel order id that is already recorded is rejected as a duplicate,
 *   so re-importing a file never double-counts.
 * - Every rejected row says why. A dry run checks everything (stock included)
 *   and writes nothing.
 * - fulfilmentSource: dispatch = packed later by fulfilment (stock is held now);
 *   counter = handed over at the sale (stock leaves the earliest lots now);
 *   none = not from recorded lots.
 */
import { and, eq, inArray } from "drizzle-orm";
import { audit } from "../audit";
import type { Actor } from "../catalogue-store";
import type { Db } from "../db";
import { costVersions, financeEvents, orderLineLots, orderLines, orders, priceRevisions, productRevisions, products, reservations, stockMovements, variants } from "../db/schema";
import { Abort, fail, isUniqueViolation, istDate, newOrderReference, normaliseEmail, normalisePhone, type Failure } from "./common";
import { packingPlan } from "./fulfilment";
import { availableUnits, reserveForOrder } from "./inventory";
import { includedTax } from "./pricing";

export const IMPORT_CHANNELS = ["phone", "whatsapp", "retail", "wholesale"] as const;
type Channel = (typeof IMPORT_CHANNELS)[number];
const SOURCES = ["dispatch", "counter", "none"] as const;
const PAYMENT = ["paid", "unpaid", "invoiced"] as const;

export const IMPORT_COLUMNS = [
  "channel",
  "externalOrderId",
  "lineId",
  "saleDate",
  "sku",
  "quantity",
  "unitPricePaise",
  "discountPaise",
  "shippingPaise",
  "customerName",
  "customerPhone",
  "customerEmail",
  "pin",
  "fulfilmentSource",
  "paymentStatus",
] as const;

/** Header plus two example rows. The rows are TEST DATA: replace them before importing. */
export const IMPORT_TEMPLATE =
  IMPORT_COLUMNS.join(",") +
  "\n" +
  "retail,TEST-SHOP-0001,1,2026-12-05,KF-PALLI-100,2,13900,0,0,TEST counter sale,,,,counter,paid\n" +
  "wholesale,TEST-WS-0001,1,2026-12-05,KF-PALLI-100,10,11000,0,0,TEST Example Stores,9876543210,,500001,dispatch,invoiced\n";

/** Small RFC 4180 CSV reader: quoted fields, doubled quotes, CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  return rows;
}

/** CSV text to row objects keyed by the header line. */
export function csvToRows(text: string): Array<Record<string, string>> | Failure {
  const table = parseCsv(text.replace(/^﻿/, ""));
  if (table.length < 2) return fail(400, "invalid_fields", "The file needs a header line and at least one row.");
  const header = table[0].map((cell) => cell.trim());
  const missing = ["channel", "externalOrderId", "saleDate", "sku", "quantity", "unitPricePaise"].filter((column) => !header.includes(column));
  if (missing.length) return fail(400, "invalid_fields", `Missing columns: ${missing.join(", ")}. Download the template for the layout.`);
  return table.slice(1).map((cells) => Object.fromEntries(header.map((name, index) => [name, (cells[index] ?? "").trim()])));
}

type Line = { row: number; lineId: string; sku: string; quantity: number; unitPricePaise: number; discountPaise: number };
type ParsedOrder = {
  key: string;
  channel: Channel;
  externalOrderId: string;
  saleDate: string;
  shippingPaise: number;
  customerName: string | null;
  customerPhone: string | null;
  customerEmail: string | null;
  pin: string | null;
  fulfilmentSource: (typeof SOURCES)[number];
  paymentStatus: (typeof PAYMENT)[number];
  lines: Line[];
  rows: number[];
};

export type ImportRowResult = { row: number; channel: string; externalOrderId: string; ok: boolean; reason?: string; reference?: string };

const int = (value: unknown): number | null => {
  if (typeof value === "number") return Number.isInteger(value) ? value : null;
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  return null;
};
const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : typeof value === "number" ? String(value) : null);

export async function importOrders(
  db: Db,
  actor: Actor,
  input: { rows?: unknown; csv?: unknown; dryRun?: unknown },
  now = new Date(),
): Promise<{ ok: true; dryRun: boolean; orders: number; committed: number; rejectedRows: number; results: ImportRowResult[] } | Failure> {
  if (typeof input.dryRun !== "boolean") return fail(400, "invalid_fields", "Set dryRun to true to preview, or false to commit.");
  let raw: unknown[];
  if (typeof input.csv === "string") {
    const parsed = csvToRows(input.csv);
    if (!Array.isArray(parsed)) return parsed;
    raw = parsed;
  } else if (Array.isArray(input.rows)) raw = input.rows;
  else return fail(400, "invalid_fields", "Send rows (JSON) or csv (text).");
  if (raw.length === 0 || raw.length > 2000) return fail(400, "invalid_fields", "Import 1 to 2000 rows at a time.");

  const results = new Map<number, ImportRowResult>();
  const reject = (row: number, channel: string, externalOrderId: string, reason: string) => results.set(row, { row, channel, externalOrderId, ok: false, reason });
  const grouped = new Map<string, ParsedOrder>();

  // 1. Check each row on its own.
  raw.forEach((value, index) => {
    const row = index + 1;
    const r = (value ?? {}) as Record<string, unknown>;
    const channel = text(r.channel)?.toLowerCase() ?? "";
    const externalOrderId = text(r.externalOrderId) ?? "";
    const problems: string[] = [];
    if (!(IMPORT_CHANNELS as readonly string[]).includes(channel)) problems.push(`channel must be one of ${IMPORT_CHANNELS.join(", ")}`);
    if (!externalOrderId || externalOrderId.length > 80) problems.push("externalOrderId is required");
    const saleDate = text(r.saleDate) ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(saleDate) || Number.isNaN(Date.parse(saleDate))) problems.push("saleDate must be YYYY-MM-DD");
    else if (saleDate > istDate(now)) problems.push("saleDate is in the future");
    const sku = text(r.sku)?.toUpperCase() ?? "";
    if (!sku) problems.push("sku is required");
    const quantity = int(r.quantity);
    if (quantity == null || quantity < 1) problems.push("quantity must be a whole number, 1 or more");
    const unitPricePaise = int(r.unitPricePaise);
    if (unitPricePaise == null || unitPricePaise < 0) problems.push("unitPricePaise must be whole paise");
    const discountPaise = r.discountPaise === undefined || r.discountPaise === "" ? 0 : int(r.discountPaise);
    if (discountPaise == null || discountPaise < 0) problems.push("discountPaise must be whole paise");
    else if (quantity != null && unitPricePaise != null && discountPaise > quantity * unitPricePaise) problems.push("discount is more than the line value");
    const shippingPaise = r.shippingPaise === undefined || r.shippingPaise === "" ? 0 : int(r.shippingPaise);
    if (shippingPaise == null || shippingPaise < 0) problems.push("shippingPaise must be whole paise");
    const source = (text(r.fulfilmentSource)?.toLowerCase() ?? "dispatch") as ParsedOrder["fulfilmentSource"];
    if (!SOURCES.includes(source)) problems.push(`fulfilmentSource must be one of ${SOURCES.join(", ")}`);
    const payment = (text(r.paymentStatus)?.toLowerCase() ?? (channel === "wholesale" ? "invoiced" : "paid")) as ParsedOrder["paymentStatus"];
    if (!PAYMENT.includes(payment)) problems.push(`paymentStatus must be one of ${PAYMENT.join(", ")}`);
    if (payment === "invoiced" && channel !== "wholesale") problems.push("only wholesale sales are invoiced");
    const customerPhone = text(r.customerPhone) ? normalisePhone(r.customerPhone) : null;
    if (text(r.customerPhone) && !customerPhone) problems.push("customerPhone is not a valid mobile number");
    const customerEmail = text(r.customerEmail) ? normaliseEmail(r.customerEmail) : null;
    if (text(r.customerEmail) && !customerEmail) problems.push("customerEmail is not valid");
    const pin = text(r.pin);
    if (pin && !/^[1-9]\d{5}$/.test(pin)) problems.push("pin must be 6 digits");
    if (source === "dispatch" && !pin && channel !== "retail") problems.push("a delivery PIN is needed for dispatch");
    if (problems.length) return reject(row, channel, externalOrderId, problems.join("; "));

    const key = `${channel}::${externalOrderId}`;
    const lineId = text(r.lineId) ?? String(row);
    const order = grouped.get(key) ?? {
      key,
      channel: channel as Channel,
      externalOrderId,
      saleDate,
      shippingPaise: shippingPaise!,
      customerName: text(r.customerName)?.slice(0, 100) ?? null,
      customerPhone,
      customerEmail,
      pin,
      fulfilmentSource: source,
      paymentStatus: payment,
      lines: [],
      rows: [],
    };
    if (order.saleDate !== saleDate || order.fulfilmentSource !== source || order.paymentStatus !== payment) {
      return reject(row, channel, externalOrderId, "rows of one order must share saleDate, fulfilmentSource and paymentStatus");
    }
    if (order.lines.some((line) => line.lineId === lineId)) return reject(row, channel, externalOrderId, `lineId ${lineId} appears twice in this order`);
    order.shippingPaise = Math.max(order.shippingPaise, shippingPaise!);
    order.lines.push({ row, lineId, sku, quantity: quantity!, unitPricePaise: unitPricePaise!, discountPaise: discountPaise! });
    order.rows.push(row);
    grouped.set(key, order);
  });

  // 2. Whole-order checks against the database.
  const skus = [...new Set([...grouped.values()].flatMap((order) => order.lines.map((line) => line.sku)))];
  const packRows = skus.length
    ? await db
        .select({ id: variants.id, sku: variants.sku, taxRateBasisPoints: variants.taxRateBasisPoints, mrpPaise: priceRevisions.mrpPaise, name: productRevisions.name })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .leftJoin(productRevisions, and(eq(productRevisions.productId, products.id), eq(productRevisions.revision, products.publishedRevision)))
        .leftJoin(priceRevisions, and(eq(priceRevisions.variantId, variants.id), eq(priceRevisions.revision, variants.publishedPriceRevision)))
        .where(inArray(variants.sku, skus))
    : [];
  const existing = grouped.size
    ? await db
        .select({ channel: orders.channel, externalOrderId: orders.externalOrderId, reference: orders.reference })
        .from(orders)
        .where(inArray(orders.externalOrderId, [...grouped.values()].map((order) => order.externalOrderId)))
    : [];
  const stock = await availableUnits(db, packRows.map((row) => row.id), now);
  const failOrder = (order: ParsedOrder, reason: string) => {
    for (const row of order.rows) reject(row, order.channel, order.externalOrderId, reason);
    grouped.delete(order.key);
  };
  for (const order of [...grouped.values()]) {
    const duplicate = existing.find((row) => row.channel === order.channel && row.externalOrderId === order.externalOrderId);
    if (duplicate) {
      failOrder(order, `Duplicate: already recorded as order ${duplicate.reference}.`);
      continue;
    }
    const problems: string[] = [];
    const need = new Map<string, number>();
    for (const line of order.lines) {
      const pack = packRows.find((row) => row.sku === line.sku);
      if (!pack) problems.push(`row ${line.row}: unknown SKU ${line.sku}`);
      else {
        if (pack.taxRateBasisPoints == null) problems.push(`row ${line.row}: set the GST rate for ${line.sku} first`);
        if (order.channel !== "wholesale" && pack.mrpPaise != null && line.unitPricePaise > pack.mrpPaise) problems.push(`row ${line.row}: price is above the pack MRP`);
        need.set(pack.id, (need.get(pack.id) ?? 0) + line.quantity);
      }
    }
    if (order.fulfilmentSource !== "none") {
      for (const [variantId, quantity] of need) {
        const left = stock.get(variantId) ?? 0;
        if (left < quantity) problems.push(`not enough released stock of ${packRows.find((row) => row.id === variantId)!.sku} (${left} free)`);
        else stock.set(variantId, left - quantity);
      }
    }
    if (problems.length) failOrder(order, problems.join("; "));
  }

  // 3. Commit each order on its own.
  let committed = 0;
  for (const order of grouped.values()) {
    if (input.dryRun) {
      for (const row of order.rows) results.set(row, { row, channel: order.channel, externalOrderId: order.externalOrderId, ok: true });
      continue;
    }
    try {
      const reference = await db.transaction(async (tx) => {
        const priced = order.lines.map((line) => {
          const pack = packRows.find((row) => row.sku === line.sku)!;
          const net = line.unitPricePaise * line.quantity - line.discountPaise;
          return { ...line, name: pack.name ?? line.sku, variantId: pack.id, taxPaise: includedTax(net, pack.taxRateBasisPoints ?? 0), net };
        });
        const gross = priced.reduce((sum, line) => sum + line.unitPricePaise * line.quantity, 0);
        const discount = priced.reduce((sum, line) => sum + line.discountPaise, 0);
        const [created] = await tx
          .insert(orders)
          .values({
            reference: newOrderReference(),
            channel: order.channel,
            externalOrderId: order.externalOrderId,
            contactName: order.customerName,
            contactPhone: order.customerPhone,
            contactEmail: order.customerEmail,
            shipPin: order.pin,
            paymentStatus: order.paymentStatus,
            fulfilmentStatus: order.fulfilmentSource === "dispatch" ? "unfulfilled" : "delivered",
            fulfilmentSource: order.fulfilmentSource,
            merchandiseGrossPaise: gross,
            discountPaise: discount,
            shippingPaise: order.shippingPaise,
            taxPaise: priced.reduce((sum, line) => sum + line.taxPaise, 0),
            grandTotalPaise: gross - discount + order.shippingPaise,
            saleDate: order.saleDate,
            paidAt: order.paymentStatus === "paid" ? new Date(`${order.saleDate}T12:00:00+05:30`) : null,
          })
          .returning();
        const costs = await tx.select().from(costVersions).where(inArray(costVersions.variantId, priced.map((line) => line.variantId)));
        const costFor = (variantId: string) =>
          costs.filter((row) => row.variantId === variantId && row.effectiveFrom <= order.saleDate).sort((a, b) => b.version - a.version)[0]?.version ?? null;
        await tx.insert(orderLines).values(
          priced.map((line) => ({
            orderId: created.id,
            variantId: line.variantId,
            sku: line.sku,
            name: line.name,
            quantity: line.quantity,
            unitPricePaise: line.unitPricePaise,
            discountPaise: line.discountPaise,
            taxPaise: line.taxPaise,
            costVersion: costFor(line.variantId),
            sourceLineId: line.lineId,
          })),
        );
        if (order.fulfilmentSource !== "none") {
          const held = await reserveForOrder(tx, created.id, priced.map((line) => ({ variantId: line.variantId, quantity: line.quantity })), new Date(now.getTime() + 365 * 86_400_000), now);
          if (!held.ok) throw new Abort(fail(409, "not_enough_stock", "Not enough released stock (it changed during the import)."));
        }
        if (order.fulfilmentSource === "counter") {
          const plan = await packingPlan(tx, created, now, true);
          for (const pick of plan.picks) {
            await tx.insert(stockMovements).values({ lotId: pick.lotId, kind: "dispatch", quantity: -pick.quantity, orderId: created.id, actorStaffId: actor.id, reason: "counter sale", at: now });
            await tx.insert(orderLineLots).values({ orderLineId: pick.orderLineId, lotId: pick.lotId, quantity: pick.quantity });
          }
          await tx.update(reservations).set({ status: "consumed" }).where(and(eq(reservations.orderId, created.id), eq(reservations.status, "live")));
        }
        // Money ledger: a credit sale posts its invoice (recognised now, collected later);
        // a sale already paid offline records the cash taken.
        if (order.paymentStatus === "invoiced" || order.paymentStatus === "paid") {
          const invoiced = order.paymentStatus === "invoiced";
          await tx.insert(financeEvents).values({
            kind: invoiced ? "credit_invoice" : "collection",
            reference: `${invoiced ? "invoice" : "sale"}:${created.reference}`,
            effectiveDate: order.saleDate,
            amountPaise: created.grandTotalPaise,
            orderId: created.id,
            channel: order.channel,
            memo: `${order.channel} ${order.externalOrderId}`,
            actorStaffId: actor.id,
          });
        }
        return created.reference;
      });
      committed += 1;
      for (const row of order.rows) results.set(row, { row, channel: order.channel, externalOrderId: order.externalOrderId, ok: true, reference });
    } catch (error) {
      const reason = error instanceof Abort ? error.failure.message : isUniqueViolation(error) ? "Duplicate: this channel order was recorded at the same time." : null;
      if (!reason) throw error;
      for (const row of order.rows) reject(row, order.channel, order.externalOrderId, reason);
    }
  }

  const list = [...results.values()].sort((a, b) => a.row - b.row);
  if (!input.dryRun) {
    await audit(db, { actor, action: "orders.imported", entityType: "import", after: { committed, rejectedRows: list.filter((row) => !row.ok).length } });
  }
  return {
    ok: true,
    dryRun: input.dryRun,
    orders: new Set(list.filter((row) => row.ok).map((row) => `${row.channel}::${row.externalOrderId}`)).size,
    committed,
    rejectedRows: list.filter((row) => !row.ok).length,
    results: list,
  };
}
