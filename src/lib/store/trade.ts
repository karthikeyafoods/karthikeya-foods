/**
 * Retailers and distributors: accounts, private trade prices, credit
 * limits, trade invoices and statements.
 *
 * - Trade prices are the published price revision's trade rate (retailers)
 *   or distributor rate (distributors). They are private: they appear only
 *   to staff with wholesale.manage, never in public product data.
 * - A trade order takes released, in-date packs from main stock (earliest
 *   expiry first) and posts one credit invoice to the ledger. Income is
 *   recognised once, on the invoice; collections are recorded with the
 *   existing finance collection step and only reduce what is owed.
 * - An account with no credit limit cannot buy on credit. A new invoice
 *   that would take the account over its limit is refused.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { audit } from "../audit";
import type { StaffIdentity } from "../auth/staff";
import { costVersions, financeEvents, orderLineLots, orderLines, orders, priceRevisions, productRevisions, products, stockMovements, tradeAccounts, variants } from "../db/schema";
import { Abort, fail, isUniqueViolation, istDate, newOrderReference, normaliseEmail, normalisePhone, type Exec, type Failure } from "./common";
import { includedTax } from "./pricing";
import { shelf } from "./stores";

type Staff = StaffIdentity;
const CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;
const GSTIN_RE = /^[0-9]{2}[A-Z0-9]{13}$/;
const clean = (value: unknown, max = 200) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
const upper = (value: unknown) => (typeof value === "string" ? value.trim().toUpperCase() : "");
const whole = (value: unknown, min = 0) => Number.isInteger(value) && (value as number) >= min;

export async function saveTradeAccount(db: Exec, actor: Staff, input: Record<string, unknown>, options: { create: boolean }): Promise<{ ok: true; code: string } | Failure> {
  const accountCode = upper(input.code);
  if (!CODE_RE.test(accountCode)) return fail(400, "invalid_fields", "An account code is 2 to 30 capital letters, digits or hyphens.");
  const values: Partial<typeof tradeAccounts.$inferInsert> = {};
  if (options.create || input.name !== undefined) {
    const name = clean(input.name, 120);
    if (!name) return fail(400, "invalid_fields", "Give the account a name.");
    values.name = name;
  }
  if (options.create || input.kind !== undefined) {
    if (input.kind !== "retailer" && input.kind !== "distributor") return fail(400, "invalid_fields", "Choose retailer or distributor.");
    values.kind = input.kind;
  }
  if (input.gstin !== undefined) {
    const gstin = upper(input.gstin) || null;
    if (gstin && !GSTIN_RE.test(gstin)) return fail(400, "invalid_fields", "A GSTIN is 15 characters, starting with the 2-digit state code.");
    values.gstin = gstin;
  }
  if (input.phone !== undefined) {
    const phone = input.phone ? normalisePhone(input.phone) : null;
    if (input.phone && !phone) return fail(400, "invalid_fields", "Enter a valid 10-digit mobile number.");
    values.phone = phone;
  }
  if (input.email !== undefined) {
    const email = input.email ? normaliseEmail(input.email) : null;
    if (input.email && !email) return fail(400, "invalid_fields", "Enter a valid email address.");
    values.email = email;
  }
  if (input.address !== undefined) values.address = clean(input.address, 300);
  if (input.creditLimitPaise !== undefined) {
    if (input.creditLimitPaise !== null && !whole(input.creditLimitPaise)) return fail(400, "invalid_fields", "Credit limit is whole paise, or empty for no credit.");
    values.creditLimitPaise = input.creditLimitPaise as number | null;
  }
  if (input.paymentTermsDays !== undefined) {
    if (input.paymentTermsDays !== null && (!whole(input.paymentTermsDays) || (input.paymentTermsDays as number) > 365)) return fail(400, "invalid_fields", "Payment terms are 0 to 365 days.");
    values.paymentTermsDays = input.paymentTermsDays as number | null;
  }
  if (typeof input.active === "boolean") values.active = input.active;
  if (options.create) {
    try {
      await db.insert(tradeAccounts).values({ ...values, code: accountCode, name: values.name!, kind: values.kind!, createdBy: actor.id });
    } catch (error) {
      if (isUniqueViolation(error)) return fail(409, "duplicate_code", "That account code is already in use.");
      throw error;
    }
    await audit(db, { actor, action: "trade_account.created", entityType: "trade_account", entityId: accountCode, after: values });
    return { ok: true, code: accountCode };
  }
  const [row] = await db.select().from(tradeAccounts).where(eq(tradeAccounts.code, accountCode)).limit(1);
  if (!row) return fail(404, "not_found", "No account with that code.");
  await db.update(tradeAccounts).set(values).where(eq(tradeAccounts.id, row.id));
  await audit(db, { actor, action: "trade_account.updated", entityType: "trade_account", entityId: accountCode, before: row, after: values });
  return { ok: true, code: accountCode };
}

/** What an account owes: credit invoices posted minus collections, across its orders. */
export async function outstandingFor(db: Exec, accountId: string): Promise<number> {
  const [row] = await db
    .select({
      owed: sql<number>`coalesce(sum(case when ${financeEvents.kind} = 'credit_invoice' then ${financeEvents.amountPaise} when ${financeEvents.kind} = 'collection' then -${financeEvents.amountPaise} else 0 end), 0)::int`,
    })
    .from(financeEvents)
    .innerJoin(orders, eq(orders.id, financeEvents.orderId))
    .where(eq(orders.tradeAccountId, accountId));
  return row?.owed ?? 0;
}

export async function listTradeAccounts(db: Exec) {
  const rows = await db.select().from(tradeAccounts).orderBy(tradeAccounts.name);
  return Promise.all(rows.map(async (row) => ({ ...row, outstandingPaise: await outstandingFor(db, row.id) })));
}

/** Trade price list (private). Packs with a published price; the rate for each account kind, null where not set. */
export async function tradePriceList(db: Exec) {
  return db
    .select({ sku: variants.sku, name: productRevisions.name, mrpPaise: priceRevisions.mrpPaise, retailerPaise: priceRevisions.tradeRatePaise, distributorPaise: priceRevisions.distributorRatePaise, taxRateBasisPoints: variants.taxRateBasisPoints })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productRevisions, and(eq(productRevisions.productId, products.id), eq(productRevisions.revision, products.publishedRevision)))
    .innerJoin(priceRevisions, and(eq(priceRevisions.variantId, variants.id), eq(priceRevisions.revision, variants.publishedPriceRevision)))
    .where(sql`${variants.publishState} <> 'archived'`)
    .orderBy(variants.sku);
}

/**
 * Invoice a trade order. Body: { accountCode, lines: [{ sku, quantity }], note?, clientReference }.
 * clientReference (e.g. the account's PO number) makes a retry return the same invoice.
 */
export async function createTradeOrder(db: Exec, actor: Staff, input: Record<string, unknown>, now = new Date()): Promise<{ ok: true; reference: string; totalPaise: number; replayed: boolean } | Failure> {
  const clientReference = clean(input.clientReference, 60);
  if (!clientReference || !/^[A-Za-z0-9_./:-]{3,60}$/.test(clientReference)) return fail(400, "invalid_fields", "Give the order a reference (the retailer's PO number, or your own), 3 to 60 letters, digits or - _ . / :.");
  const [account] = await db.select().from(tradeAccounts).where(eq(tradeAccounts.code, upper(input.accountCode))).limit(1);
  if (!account || !account.active) return fail(404, "not_found", "Choose an active retailer or distributor.");
  const externalOrderId = `${account.code}:${clientReference}`;
  const [earlier] = await db.select().from(orders).where(and(eq(orders.channel, "wholesale"), eq(orders.externalOrderId, externalOrderId))).limit(1);
  if (earlier) return { ok: true, reference: earlier.reference, totalPaise: earlier.grandTotalPaise, replayed: true };
  if (account.creditLimitPaise == null) return fail(409, "no_credit", "This account has no credit limit set, so it cannot buy on credit.");
  const raw = Array.isArray(input.lines) ? (input.lines as Array<{ sku?: unknown; quantity?: unknown }>) : [];
  if (raw.length === 0 || raw.length > 100 || raw.some((line) => typeof line.sku !== "string" || !whole(line.quantity, 1))) return fail(400, "invalid_fields", "Each line needs a SKU and a whole number of packs.");
  const skus = raw.map((line) => upper(line.sku));
  if (new Set(skus).size !== skus.length) return fail(400, "invalid_fields", "List each SKU once.");
  const prices = (await tradePriceList(db)).filter((row) => skus.includes(row.sku));
  const lines: Array<{ sku: string; name: string; quantity: number; unitPricePaise: number; netPaise: number; taxPaise: number }> = [];
  for (const line of raw) {
    const sku = upper(line.sku);
    const price = prices.find((row) => row.sku === sku);
    const rate = account.kind === "retailer" ? price?.retailerPaise : price?.distributorPaise;
    if (!price || rate == null) return fail(422, "not_purchasable", `${sku} has no published ${account.kind} price.`);
    if (price.taxRateBasisPoints == null) return fail(422, "not_purchasable", `${sku} has no GST rate set.`);
    const net = rate * (line.quantity as number);
    lines.push({ sku, name: price.name, quantity: line.quantity as number, unitPricePaise: rate, netPaise: net, taxPaise: includedTax(net, price.taxRateBasisPoints) });
  }
  const total = lines.reduce((sum, line) => sum + line.netPaise, 0);
  try {
    return await db.transaction(async (tx) => {
      // Lock the account row so two invoices cannot both fit under the limit.
      const [locked] = await tx.select().from(tradeAccounts).where(eq(tradeAccounts.id, account.id)).for("update");
      if (!locked?.active || locked.creditLimitPaise == null) throw new Abort(fail(409, "no_credit", "This account is not approved for credit."));
      const owed = await outstandingFor(tx, account.id);
      if (owed + total > locked.creditLimitPaise) {
        throw new Abort(fail(409, "credit_limit", `This would take ${account.name} to ₹${((owed + total) / 100).toFixed(2)} owed, over the ₹${(locked.creditLimitPaise / 100).toFixed(2)} limit.`, { outstandingPaise: owed }));
      }
      const packs = await tx.select({ id: variants.id, sku: variants.sku }).from(variants).where(inArray(variants.sku, skus));
      const today = istDate(now);
      const pool = await shelf(tx, null, { variantIds: packs.map((pack) => pack.id), lock: true, sellableOn: today });
      const picks: Array<{ sku: string; lotId: string; quantity: number }> = [];
      for (const line of lines) {
        const variantId = packs.find((pack) => pack.sku === line.sku)!.id;
        let left = line.quantity;
        for (const lot of pool) {
          if (left === 0) break;
          if (lot.variantId !== variantId || lot.free <= 0) continue;
          const take = Math.min(lot.free, left);
          lot.free -= take;
          left -= take;
          picks.push({ sku: line.sku, lotId: lot.lotId, quantity: take });
        }
        if (left > 0) throw new Abort(fail(409, "not_enough_stock", `Only ${line.quantity - left} of ${line.sku} free in main stock.`));
      }
      const [order] = await tx
        .insert(orders)
        .values({
          reference: newOrderReference(),
          channel: "wholesale",
          externalOrderId,
          contactName: account.name,
          contactEmail: account.email,
          contactPhone: account.phone,
          paymentStatus: "invoiced",
          fulfilmentStatus: "dispatched",
          fulfilmentSource: "trade",
          merchandiseGrossPaise: total,
          taxPaise: lines.reduce((sum, line) => sum + line.taxPaise, 0),
          grandTotalPaise: total,
          saleDate: today,
          tradeAccountId: account.id,
          createdAt: now,
        })
        .returning();
      const costs = await tx.select().from(costVersions).where(inArray(costVersions.variantId, packs.map((pack) => pack.id)));
      const costFor = (variantId: string) => costs.filter((row) => row.variantId === variantId && row.effectiveFrom <= today).sort((a, b) => b.version - a.version)[0]?.version ?? null;
      const inserted = await tx
        .insert(orderLines)
        .values(lines.map((line) => { const variantId = packs.find((pack) => pack.sku === line.sku)!.id; return { orderId: order.id, variantId, sku: line.sku, name: line.name, quantity: line.quantity, unitPricePaise: line.unitPricePaise, discountPaise: 0, taxPaise: line.taxPaise, costVersion: costFor(variantId) }; }))
        .returning({ id: orderLines.id, sku: orderLines.sku });
      for (const pick of picks) {
        await tx.insert(stockMovements).values({ lotId: pick.lotId, kind: "dispatch", quantity: -pick.quantity, orderId: order.id, actorStaffId: actor.id, reason: `Trade invoice ${order.reference}`, at: now });
        await tx.insert(orderLineLots).values({ orderLineId: inserted.find((row) => row.sku === pick.sku)!.id, lotId: pick.lotId, quantity: pick.quantity });
      }
      await tx.insert(financeEvents).values({ kind: "credit_invoice", reference: `trade:${externalOrderId}`, effectiveDate: today, amountPaise: total, orderId: order.id, channel: "wholesale", memo: [`Trade invoice to ${account.name}`, clean(input.note, 300)].filter(Boolean).join(": "), actorStaffId: actor.id });
      await audit(tx, { actor, action: "trade.invoiced", entityType: "order", entityId: order.reference, after: { account: account.code, totalPaise: total, clientReference } });
      return { ok: true as const, reference: order.reference, totalPaise: total, replayed: false };
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure;
    if (isUniqueViolation(error)) return createTradeOrder(db, actor, input, now);
    throw error;
  }
}

/** An account's statement: each invoice and collection with the running balance, plus what is overdue. */
export async function tradeStatement(db: Exec, accountCode: string, now = new Date()) {
  const [account] = await db.select().from(tradeAccounts).where(eq(tradeAccounts.code, upper(accountCode))).limit(1);
  if (!account) return null;
  const rows = await db
    .select({ kind: financeEvents.kind, amountPaise: financeEvents.amountPaise, date: financeEvents.effectiveDate, reference: financeEvents.reference, order: orders.reference, memo: financeEvents.memo })
    .from(financeEvents)
    .innerJoin(orders, eq(orders.id, financeEvents.orderId))
    .where(and(eq(orders.tradeAccountId, account.id), inArray(financeEvents.kind, ["credit_invoice", "collection"])))
    .orderBy(financeEvents.effectiveDate, financeEvents.id);
  let balance = 0;
  const lines = rows.map((row) => {
    const signed = row.kind === "credit_invoice" ? row.amountPaise : -row.amountPaise;
    balance += signed;
    return { date: row.date, kind: row.kind === "credit_invoice" ? "invoice" : "payment", order: row.order, amountPaise: signed, balancePaise: balance, memo: row.memo };
  });
  const today = istDate(now);
  const terms = account.paymentTermsDays ?? 0;
  const byOrder = new Map<string, { date: string; owed: number }>();
  for (const row of rows) {
    const entry = byOrder.get(row.order) ?? { date: row.date, owed: 0 };
    entry.owed += row.kind === "credit_invoice" ? row.amountPaise : -row.amountPaise;
    if (row.kind === "credit_invoice") entry.date = row.date;
    byOrder.set(row.order, entry);
  }
  const overdue = [...byOrder.entries()]
    .map(([order, entry]) => ({ order, invoicedOn: entry.date, dueOn: istDate(new Date(`${entry.date}T12:00:00+05:30`).getTime() + terms * 86_400_000), owedPaise: entry.owed }))
    .filter((row) => row.owedPaise > 0 && row.dueOn < today);
  return {
    account: { code: account.code, name: account.name, kind: account.kind, gstin: account.gstin, creditLimitPaise: account.creditLimitPaise, paymentTermsDays: account.paymentTermsDays },
    lines,
    balancePaise: balance,
    availableCreditPaise: account.creditLimitPaise == null ? 0 : Math.max(0, account.creditLimitPaise - balance),
    overdue,
  };
}
