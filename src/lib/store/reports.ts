/**
 * Owner and finance reports (sign-off: Reporting and reconciliation).
 *
 * Recognition
 * - Website sale: on its verified capture date.
 * - Credit (trade) sale: on the date its credit invoice was posted. A later
 *   collection is cash only.
 * - Other offline sale already paid (phone, WhatsApp, retail): on its sale date.
 * - Refund: on the day it was approved, reducing merchandise and shipping.
 * - Restocked return: reverses that pack's product cost on the review date.
 *
 * Net merchandise sales = selling value excluding tax and delivery, less
 * discounts and refunds. Gross margin = net merchandise sales less product
 * cost. Contribution before marketing = gross margin + net shipping revenue
 * − courier − packing − gateway fees. Order-level costs follow the order's
 * recognition date, so a fee learnt from a later payout lands on the sale.
 * Missing costs are listed under coverage, never treated as zero silently.
 *
 * All dates are India Standard Time calendar days.
 */
import { eq, ne } from "drizzle-orm";
import { costVersions, financeEvents, lots, orderLines, orderReturns, orders, refunds, shipments } from "../db/schema";
import { allocate } from "./pricing";
import { istDate, type Exec } from "./common";

export const REPORTS = {
  sales: "Sales, margin and contribution",
  sku: "Sales and margin by SKU",
  cash: "Cash, payouts and open invoices",
  pnl: "Profit and loss (management view)",
  growth: "Customers and campaigns",
} as const;
export type ReportName = keyof typeof REPORTS;

export type ReportFilters = { from: string; to: string; channel: string | null; sku: string | null; campaign: string | null };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Read ?from=&to=&channel=&sku=&campaign=; the default period is this month to date. */
export function readFilters(params: URLSearchParams, now = new Date()): ReportFilters | string {
  const today = istDate(now);
  const from = params.get("from") || `${today.slice(0, 8)}01`;
  const to = params.get("to") || today;
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) return "Dates must be YYYY-MM-DD.";
  if (from > to) return "The start date is after the end date.";
  const pick = (key: string) => params.get(key)?.trim() || null;
  return { from, to, channel: pick("channel"), sku: pick("sku")?.toUpperCase() ?? null, campaign: pick("campaign") };
}

type Totals = {
  netMerchandiseSalesPaise: number;
  refundedMerchandisePaise: number;
  productCostPaise: number;
  grossMarginPaise: number;
  shippingRevenuePaise: number;
  courierCostPaise: number;
  packagingCostPaise: number;
  gatewayFeesPaise: number;
  contributionBeforeMarketingPaise: number | null;
  paidOrders: number;
  paidAovPaise: number | null;
};

export type SalesRecord = {
  date: string;
  type: "sale" | "refund" | "return";
  order: string;
  channel: string;
  sku: string | null;
  campaign: string | null;
  units: number;
  netSalesPaise: number;
  productCostPaise: number;
  shippingPaise: number;
  courierPaise: number;
  packagingPaise: number;
  gatewayFeesPaise: number;
};

type Coverage = { costsComplete: boolean; gaps: string[]; missingFeeds: string[] };

/**
 * Build per-record facts. Returns sale/refund/return records for every
 * recognised order plus coverage problems, before any period filter.
 */
async function salesRecords(db: Exec) {
  const [orderRows, lineRows, costRows, shipmentRows, ledger, refundRows, returnRows] = await Promise.all([
    db.select().from(orders).where(ne(orders.fulfilmentStatus, "cancelled")),
    db.select().from(orderLines),
    db.select().from(costVersions),
    db.select().from(shipments),
    db.select().from(financeEvents),
    db.select().from(refunds).where(ne(refunds.state, "failed")),
    db
      .select({ orderId: orderReturns.orderId, quantity: orderReturns.quantity, reviewedAt: orderReturns.reviewedAt, variantId: lots.variantId })
      .from(orderReturns)
      .innerJoin(lots, eq(lots.id, orderReturns.lotId))
      .where(eq(orderReturns.decision, "restock")),
  ]);

  const firstDate = (orderId: string, kind: "capture" | "credit_invoice") =>
    ledger
      .filter((event) => event.orderId === orderId && event.kind === kind && event.amountPaise > 0 && event.reversalOf == null)
      .map((event) => event.effectiveDate)
      .sort()[0] ?? null;

  const unitCost = (line: (typeof lineRows)[number], date: string): number | null => {
    const versions = costRows.filter((row) => row.variantId === line.variantId);
    const exact = line.costVersion != null ? versions.find((row) => row.version === line.costVersion) : undefined;
    if (exact) return exact.unitCostPaise;
    const fallback = versions.filter((row) => row.effectiveFrom <= date).sort((a, b) => b.version - a.version)[0];
    return fallback?.unitCostPaise ?? null;
  };

  const records: SalesRecord[] = [];
  const gaps: Array<{ date: string; channel: string; order: string; text: string }> = [];
  const paid: Array<{ date: string; order: string; channel: string; campaign: string | null; skus: Map<string, number> }> = [];

  for (const order of orderRows) {
    const invoiceDate = firstDate(order.id, "credit_invoice");
    const captureDate = order.channel === "website" ? firstDate(order.id, "capture") : null;
    const recognised = invoiceDate ?? (order.channel === "website" ? captureDate : order.paymentStatus === "paid" ? (order.saleDate ?? istDate(order.createdAt)) : null);
    if (!recognised) continue;
    const paidDate = invoiceDate ? (order.paymentStatus === "paid" && order.paidAt ? istDate(order.paidAt) : null) : recognised;

    const lines = lineRows.filter((line) => line.orderId === order.id);
    const netByLine = lines.map((line) => line.unitPricePaise * line.quantity - line.discountPaise - line.taxPaise);
    const base = { order: order.reference, channel: order.channel, campaign: order.campaignId };

    lines.forEach((line, index) => {
      const cost = unitCost(line, recognised);
      if (cost == null) gaps.push({ date: recognised, channel: order.channel, order: order.reference, text: `${order.reference}: no product cost for ${line.sku}` });
      records.push({ ...base, date: recognised, type: "sale", sku: line.sku, units: line.quantity, netSalesPaise: netByLine[index], productCostPaise: (cost ?? 0) * line.quantity, shippingPaise: 0, courierPaise: 0, packagingPaise: 0, gatewayFeesPaise: 0 });
    });

    // Order-level revenue and costs, on the sale's date.
    const parcel = shipmentRows.filter((row) => row.orderId === order.id);
    const fees = -ledger.filter((event) => event.orderId === order.id && event.kind === "gateway_fee").reduce((sum, event) => sum + event.amountPaise, 0);
    records.push({
      ...base,
      date: recognised,
      type: "sale",
      sku: null,
      units: 0,
      netSalesPaise: 0,
      productCostPaise: 0,
      shippingPaise: order.shippingPaise,
      courierPaise: parcel.reduce((sum, row) => sum + (row.courierCostPaise ?? 0), 0),
      packagingPaise: parcel.reduce((sum, row) => sum + (row.packagingCostPaise ?? 0), 0),
      gatewayFeesPaise: fees,
    });
    if (order.fulfilmentSource === "dispatch") {
      if (parcel.length === 0) gaps.push({ ...base, date: recognised, text: `${order.reference}: not dispatched yet, so courier and packing costs are not in` });
      else if (parcel.some((row) => row.courierCostPaise == null || row.packagingCostPaise == null)) gaps.push({ ...base, date: recognised, text: `${order.reference}: courier or packing cost not entered` });
    }
    if (order.channel === "website" && !ledger.some((event) => event.orderId === order.id && event.kind === "gateway_fee")) {
      gaps.push({ ...base, date: recognised, text: `${order.reference}: gateway fee not known until the payout is recorded` });
    }
    if (paidDate) paid.push({ ...base, date: paidDate, skus: new Map(lines.map((line, index) => [line.sku, netByLine[index]])) });

    // Refunds reduce sales on the day they are approved, spread over the lines by value.
    for (const refund of refundRows.filter((row) => row.orderId === order.id)) {
      const date = istDate(refund.createdAt);
      const shares = allocate(refund.merchandisePaise, netByLine.map((value) => Math.max(value, 0)));
      lines.forEach((line, index) => {
        if (shares[index]) records.push({ ...base, date, type: "refund", sku: line.sku, units: 0, netSalesPaise: -shares[index], productCostPaise: 0, shippingPaise: 0, courierPaise: 0, packagingPaise: 0, gatewayFeesPaise: 0 });
      });
      if (refund.shippingPaise) records.push({ ...base, date, type: "refund", sku: null, units: 0, netSalesPaise: 0, productCostPaise: 0, shippingPaise: -refund.shippingPaise, courierPaise: 0, packagingPaise: 0, gatewayFeesPaise: 0 });
    }

    // Packs put back into stock no longer count as sold cost.
    for (const ret of returnRows.filter((row) => row.orderId === order.id)) {
      const line = lines.find((row) => row.variantId === ret.variantId);
      if (!line) continue;
      const cost = unitCost(line, recognised) ?? 0;
      records.push({ ...base, date: istDate(ret.reviewedAt), type: "return", sku: line.sku, units: -ret.quantity, netSalesPaise: 0, productCostPaise: -cost * ret.quantity, shippingPaise: 0, courierPaise: 0, packagingPaise: 0, gatewayFeesPaise: 0 });
    }
  }
  return { records, gaps, paid, ledger, orderRows };
}

function inPeriod(date: string, filters: ReportFilters) {
  return date >= filters.from && date <= filters.to;
}

function matches(record: { channel: string; campaign: string | null }, filters: ReportFilters) {
  return (!filters.channel || record.channel === filters.channel) && (!filters.campaign || record.campaign === filters.campaign);
}

function totals(records: SalesRecord[], paid: Array<{ order: string; skus: Map<string, number> }>, sku: string | null): Totals {
  const sum = (key: keyof SalesRecord) => records.reduce((acc, record) => acc + (record[key] as number), 0);
  const net = sum("netSalesPaise");
  const cost = sum("productCostPaise");
  const margin = net - cost;
  const orderLevel = { shipping: sum("shippingPaise"), courier: sum("courierPaise"), packaging: sum("packagingPaise"), fees: sum("gatewayFeesPaise") };
  const paidValue = paid.reduce((acc, row) => acc + (sku ? (row.skus.get(sku) ?? 0) : [...row.skus.values()].reduce((a, b) => a + b, 0)), 0);
  return {
    netMerchandiseSalesPaise: net,
    refundedMerchandisePaise: -records.filter((record) => record.type === "refund").reduce((acc, record) => acc + record.netSalesPaise, 0),
    productCostPaise: cost,
    grossMarginPaise: margin,
    shippingRevenuePaise: orderLevel.shipping,
    courierCostPaise: orderLevel.courier,
    packagingCostPaise: orderLevel.packaging,
    gatewayFeesPaise: orderLevel.fees,
    // Delivery, parcels and fees belong to whole orders, so they are not split by SKU.
    contributionBeforeMarketingPaise: sku ? null : margin + orderLevel.shipping - orderLevel.courier - orderLevel.packaging - orderLevel.fees,
    paidOrders: paid.length,
    paidAovPaise: paid.length ? Math.round(paidValue / paid.length) : null,
  };
}

async function freshness(db: Exec, now: Date, facts?: { ledger: Array<{ createdAt: Date; kind: string; effectiveDate: string }>; orderRows: Array<{ createdAt: Date }> }) {
  const ledger = facts?.ledger ?? (await db.select().from(financeEvents));
  const orderRows = facts?.orderRows ?? (await db.select({ createdAt: orders.createdAt }).from(orders));
  const latest = (dates: Date[]) => (dates.length ? new Date(Math.max(...dates.map((date) => date.getTime()))).toISOString() : null);
  const payouts = ledger.filter((event) => event.kind === "payout").map((event) => event.effectiveDate).sort();
  return {
    generatedAt: now.toISOString(),
    latestOrderAt: latest(orderRows.map((row) => row.createdAt)),
    latestLedgerAt: latest(ledger.map((row) => row.createdAt)),
    latestPayoutDate: payouts.at(-1) ?? null,
  };
}

const SALES_BASIS =
  "Website sales count on verified capture, credit sales on the posted invoice, other paid offline sales on their sale date; refunds on the day approved. Amounts exclude GST. Delivery, courier, packing and gateway fees follow the order's sale date. IST calendar days.";

export async function buildReport(db: Exec, name: ReportName, filters: ReportFilters, now = new Date()) {
  if (name === "cash") return cashReport(db, filters, now);
  if (name === "pnl") return profitAndLoss(db, filters, now);
  const facts = await salesRecords(db);
  const scoped = facts.records.filter((record) => inPeriod(record.date, filters) && matches(record, filters));
  const records = filters.sku ? scoped.filter((record) => record.sku === filters.sku) : scoped;
  const paid = facts.paid.filter((row) => inPeriod(row.date, filters) && matches(row, filters) && (!filters.sku || row.skus.has(filters.sku)));
  const gaps = facts.gaps.filter((gap) => inPeriod(gap.date, filters) && matches({ ...gap, campaign: null }, { ...filters, campaign: null }));
  const coverage: Coverage = { costsComplete: gaps.length === 0, gaps: gaps.map((gap) => gap.text), missingFeeds: [] };
  const common = { name, title: REPORTS[name], filters, period: { from: filters.from, to: filters.to, timeZone: "Asia/Kolkata" }, basis: SALES_BASIS, freshness: await freshness(db, now, facts), coverage };

  if (name === "sku") {
    const skus = [...new Set(records.filter((record) => record.sku).map((record) => record.sku!))].sort();
    const rows = skus.map((sku) => {
      const mine = records.filter((record) => record.sku === sku);
      const net = mine.reduce((sum, record) => sum + record.netSalesPaise, 0);
      const cost = mine.reduce((sum, record) => sum + record.productCostPaise, 0);
      return {
        sku,
        units: mine.reduce((sum, record) => sum + (record.type === "sale" ? record.units : 0), 0),
        netMerchandiseSalesPaise: net,
        productCostPaise: cost,
        grossMarginPaise: net - cost,
        marginPercent: net > 0 ? Math.round(((net - cost) / net) * 1000) / 10 : null,
        costComplete: !gaps.some((gap) => gap.text.endsWith(`for ${sku}`)),
      };
    });
    return { ...common, values: { rows, total: totals(records.filter((record) => record.sku), paid, filters.sku) }, records: rows };
  }

  if (name === "growth") {
    const orderById = new Map(facts.orderRows.map((order) => [order.reference, order]));
    const customerOf = (reference: string) => {
      const order = orderById.get(reference)!;
      return order.customerId ?? order.contactEmail?.toLowerCase() ?? order.contactPhone ?? `order:${reference}`;
    };
    const allPaid = facts.paid.filter((row) => matches(row, filters));
    const buyers = new Set(paid.map((row) => customerOf(row.order)));
    const repeat = [...buyers].filter((customer) => allPaid.filter((row) => row.date <= filters.to && customerOf(row.order) === customer).length >= 2);
    const spend = facts.ledger.filter((event) => event.kind === "marketing_spend" && inPeriod(event.effectiveDate, filters));
    const campaigns = [...new Set([...records.map((record) => record.campaign).filter((value): value is string => Boolean(value)), ...spend.map((event) => event.memo ?? "")])].filter(Boolean).sort();
    const rows = campaigns.map((campaign) => {
      const net = records.filter((record) => record.campaign === campaign).reduce((sum, record) => sum + record.netSalesPaise, 0);
      const cost = -spend.filter((event) => event.memo === campaign).reduce((sum, event) => sum + event.amountPaise, 0);
      return { campaign, attributableNetSalesPaise: net, spendPaise: cost, orders: new Set(records.filter((record) => record.campaign === campaign && record.type === "sale").map((record) => record.order)).size };
    });
    const net = records.reduce((sum, record) => sum + record.netSalesPaise, 0);
    const attributed = rows.reduce((sum, row) => sum + row.attributableNetSalesPaise, 0);
    return {
      ...common,
      coverage: { ...coverage, missingFeeds: ["Site visits are not collected yet, so conversion cannot be measured."] },
      values: {
        paidOrders: paid.length,
        customers: buyers.size,
        repeatBuyers: repeat.length,
        netMerchandiseSalesPaise: net,
        attributableNetSalesPaise: attributed,
        attributionCoveragePercent: net > 0 ? Math.round((attributed / net) * 1000) / 10 : null,
        marketingSpendPaise: rows.reduce((sum, row) => sum + row.spendPaise, 0),
        campaigns: rows,
      },
      records: rows,
    };
  }

  const channels = [...new Set(records.map((record) => record.channel))].sort();
  return {
    ...common,
    values: {
      total: totals(records, paid, filters.sku),
      byChannel: Object.fromEntries(
        channels.map((channel) => [
          channel,
          totals(
            records.filter((record) => record.channel === channel),
            paid.filter((row) => row.channel === channel),
            filters.sku,
          ),
        ]),
      ),
    },
    records,
  };
}

/** Money in and out, separate from sales recognition. Channel, SKU and campaign filters do not apply to cash. */
async function cashReport(db: Exec, filters: ReportFilters, now: Date) {
  const ledger = await db.select().from(financeEvents);
  const period = ledger.filter((event) => inPeriod(event.effectiveDate, filters));
  const sum = (rows: typeof ledger, ...kinds: string[]) => rows.filter((event) => kinds.includes(event.kind)).reduce((acc, event) => acc + event.amountPaise, 0);
  const upTo = ledger.filter((event) => event.effectiveDate <= filters.to);
  const invoicedOrders = new Set(upTo.filter((event) => event.kind === "credit_invoice").map((event) => event.orderId));
  const openInvoices = sum(upTo.filter((event) => invoicedOrders.has(event.orderId)), "credit_invoice") - sum(upTo.filter((event) => invoicedOrders.has(event.orderId)), "collection");
  const reversed = new Set(ledger.map((event) => event.reversalOf).filter((id) => id != null));
  const unmatched = ledger.filter((event) => event.kind === "bank_receipt" && event.reversalOf == null && !reversed.has(event.id) && !event.payoutReference && event.effectiveDate <= filters.to);
  const unsettledAtEnd = sum(upTo, "capture", "refund", "gateway_fee") - sum(upTo, "payout");
  return {
    name: "cash" as const,
    title: REPORTS.cash,
    filters,
    period: { from: filters.from, to: filters.to, timeZone: "Asia/Kolkata" },
    basis: "Ledger entries by effective date. Collected cash is website captures plus offline payments and invoice collections. Balances are as at the end date. Channel, SKU and campaign filters do not apply.",
    freshness: await freshness(db, now),
    coverage: {
      costsComplete: true,
      gaps: unmatched.length ? [`${unmatched.length} bank deposit(s) not matched to a payout`] : [],
      missingFeeds: [] as string[],
    },
    values: {
      collectedCashPaise: sum(period, "capture", "collection"),
      completedRefundsPaise: -sum(period, "refund"),
      gatewayFeesPaise: -sum(period, "gateway_fee"),
      payoutsPaise: sum(period, "payout"),
      bankReceiptsPaise: sum(period, "bank_receipt"),
      unsettledGatewayBalancePaise: unsettledAtEnd,
      openTradeInvoicesPaise: openInvoices,
      unmatchedDepositsPaise: unmatched.reduce((acc, event) => acc + event.amountPaise, 0),
      marketingSpendPaise: -sum(period, "marketing_spend"),
      otherExpensesPaise: -sum(period, "expense"),
      supplierPaymentsPaise: -sum(period, "supplier_payment"),
    },
    records: period
      .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate) || a.id - b.id)
      .map((event) => ({ date: event.effectiveDate, kind: event.kind, reference: event.reference, amountPaise: event.amountPaise, payout: event.payoutReference, memo: event.memo, reversalOf: event.reversalOf })),
  };
}

/**
 * Management profit and loss for the period: recognised sales less product
 * cost, order costs, marketing and expenses. Income is counted once, from
 * the sales recognition rules; ledger collections and supplier payments are
 * cash, not income or expense, so they are left out here. Purchased
 * materials reach this report only through product unit costs.
 */
async function profitAndLoss(db: Exec, filters: ReportFilters, now: Date) {
  const unfiltered = { ...filters, channel: null, sku: null, campaign: null };
  const facts = await salesRecords(db);
  const records = facts.records.filter((record) => inPeriod(record.date, unfiltered));
  const paid = facts.paid.filter((row) => inPeriod(row.date, unfiltered));
  const gaps = facts.gaps.filter((gap) => inPeriod(gap.date, unfiltered)).map((gap) => gap.text);
  const sales = totals(records, paid, null);
  const period = facts.ledger.filter((event) => inPeriod(event.effectiveDate, unfiltered));
  const marketing = -period.filter((event) => event.kind === "marketing_spend").reduce((sum, event) => sum + event.amountPaise, 0);
  const expenses: Record<string, number> = {};
  for (const event of period.filter((row) => row.kind === "expense")) expenses[event.category ?? "other"] = (expenses[event.category ?? "other"] ?? 0) - event.amountPaise;
  const expenseTotal = Object.values(expenses).reduce((sum, value) => sum + value, 0);
  const contribution = sales.contributionBeforeMarketingPaise ?? 0;
  const missingFeeds: string[] = [];
  if (expenseTotal === 0) missingFeeds.push("No expenses are recorded for this period; the result is before overheads.");
  return {
    name: "pnl" as const,
    title: REPORTS.pnl,
    filters: unfiltered,
    period: { from: filters.from, to: filters.to, timeZone: "Asia/Kolkata" },
    basis: `${SALES_BASIS} Expenses and marketing by their entry date. Supplier payments and collections are cash movements and are not counted again here. This is a management view, not a statutory statement; channel, SKU and campaign filters do not apply.`,
    freshness: await freshness(db, now, facts),
    coverage: { costsComplete: gaps.length === 0, gaps, missingFeeds },
    values: {
      netMerchandiseSalesPaise: sales.netMerchandiseSalesPaise,
      productCostPaise: sales.productCostPaise,
      grossMarginPaise: sales.grossMarginPaise,
      shippingRevenuePaise: sales.shippingRevenuePaise,
      courierCostPaise: sales.courierCostPaise,
      packagingCostPaise: sales.packagingCostPaise,
      gatewayFeesPaise: sales.gatewayFeesPaise,
      contributionBeforeMarketingPaise: contribution,
      marketingSpendPaise: marketing,
      expensesByCategory: expenses,
      expensesPaise: expenseTotal,
      operatingResultPaise: contribution - marketing - expenseTotal,
    },
    records: Object.entries(expenses).map(([category, amountPaise]) => ({ category, amountPaise })),
  };
}

/** The same rows as the report, as CSV (amounts in paise). */
export function toCsv(records: Array<Record<string, unknown>>): string {
  if (records.length === 0) return "";
  const columns = Object.keys(records[0]);
  const cell = (value: unknown) => {
    const text = value == null ? "" : String(value);
    const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [columns.join(","), ...records.map((record) => columns.map((column) => cell(record[column])).join(","))].join("\n") + "\n";
}

