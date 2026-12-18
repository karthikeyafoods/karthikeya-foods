/**
 * Server-side quote (sign-off: Checkout). The browser's basket is only a list
 * of SKUs and quantities; every price, discount, delivery fee and tax amount
 * comes from the published catalogue here. The quote version is a hash of
 * the result, so an order placed against an out-of-date quote is refused
 * with the new one.
 */
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { categories, coupons, orders, priceRevisions, productRevisions, products, variants } from "../db/schema";
import { fail, hashOf, type Exec, type Failure } from "./common";
import { checkPin, packShipsTo } from "./delivery";
import { availableUnits } from "./inventory";
import { couponDiscounts, includedTax, type Coupon } from "./pricing";

export const MAX_LINES = 20;
export const MAX_QUANTITY = 20;

export type BasketLine = { sku: string; quantity: number };

export type Blocker = { sku: string; code: string; message: string; available?: number };

export type QuoteLine = {
  sku: string;
  slug: string;
  name: string;
  weightGrams: number | null;
  quantity: number;
  unitPricePaise: number;
  mrpPaise: number | null;
  grossPaise: number;
  discountPaise: number;
  taxPaise: number;
  totalPaise: number;
  priceRevision: number;
};

export type Quote = {
  ok: true;
  pin: string;
  delivery: { feePaise: number; etaDays: number | null };
  lines: QuoteLine[];
  coupon: { code: string; applied: boolean; message: string | null } | null;
  merchandiseGrossPaise: number;
  discountPaise: number;
  shippingPaise: number;
  taxPaise: number;
  grandTotalPaise: number;
  currency: "INR";
  quoteVersion: string;
};

/** What the order service needs beyond the public quote. */
export type InternalLine = QuoteLine & { variantId: string; taxRateBasisPoints: number };
export type InternalQuote = Quote & { internal: { lines: InternalLine[]; coupon: Coupon | null; campaignId: string | null } };

/** Merge repeats, check shape and limits. */
export function parseBasket(lines: unknown): BasketLine[] | null {
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > MAX_LINES) return null;
  const merged = new Map<string, number>();
  for (const line of lines) {
    if (!line || typeof line !== "object") return null;
    const { sku, quantity } = line as { sku?: unknown; quantity?: unknown };
    if (typeof sku !== "string" || !sku.trim() || !Number.isInteger(quantity) || (quantity as number) < 1) return null;
    const key = sku.trim().toUpperCase();
    merged.set(key, (merged.get(key) ?? 0) + (quantity as number));
  }
  if ([...merged.values()].some((quantity) => quantity > MAX_QUANTITY)) return null;
  return [...merged].map(([sku, quantity]) => ({ sku, quantity }));
}

export function normaliseCoupon(code: unknown): string | null {
  if (typeof code !== "string") return null;
  const value = code.trim().toUpperCase();
  return value ? value : null;
}

/** Published, priced packs by SKU, with the name customers see. */
export async function sellablePacks(db: Exec, skus: string[]) {
  if (skus.length === 0) return [];
  return db
    .select({
      variantId: variants.id,
      sku: variants.sku,
      weightGrams: variants.weightGrams,
      taxRateBasisPoints: variants.taxRateBasisPoints,
      deliveryRules: variants.deliveryRules,
      priceRevision: variants.publishedPriceRevision,
      mrpPaise: priceRevisions.mrpPaise,
      sellingPricePaise: priceRevisions.sellingPricePaise,
      productId: products.id,
      slug: products.slug,
      productState: products.publishState,
      name: productRevisions.name,
      packState: variants.publishState,
      productOnline: products.availableOnline,
      packOnline: variants.availableOnline,
      categoryActive: categories.active,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .leftJoin(categories, eq(categories.code, products.categoryCode))
    .leftJoin(productRevisions, and(eq(productRevisions.productId, products.id), eq(productRevisions.revision, products.publishedRevision)))
    .leftJoin(priceRevisions, and(eq(priceRevisions.variantId, variants.id), eq(priceRevisions.revision, variants.publishedPriceRevision)))
    .where(inArray(variants.sku, skus));
}

type PackRow = Awaited<ReturnType<typeof sellablePacks>>[number];

/**
 * Listed on the website: published with live text, not taken off the website
 * (product or pack), not archived and not in a closed category. Price and GST
 * are checked separately so the customer is told which is missing.
 */
export function listedOnline(pack: PackRow | undefined): pack is PackRow & { name: string } {
  return Boolean(
    pack &&
      pack.productState === "published" &&
      pack.name &&
      pack.productOnline &&
      pack.packOnline &&
      pack.packState !== "archived" &&
      pack.categoryActive !== false,
  );
}

/** Discount already promised on live orders for an offer, for its budget. */
export async function discountGiven(db: Exec, code: string): Promise<number> {
  const [{ given }] = await db
    .select({ given: sql<number>`coalesce(sum(${orders.discountPaise}), 0)::int` })
    .from(orders)
    .where(and(eq(orders.couponCode, code), inArray(orders.paymentStatus, ["unpaid", "pending", "paid", "late_capture_review"]), ne(orders.fulfilmentStatus, "cancelled")));
  return given;
}

export async function buildQuote(
  db: Exec,
  input: { lines: unknown; pin: unknown; couponCode?: unknown },
  now = new Date(),
): Promise<InternalQuote | Failure> {
  const basket = parseBasket(input.lines);
  if (!basket) return fail(400, "invalid_fields", `Each line needs a SKU and a quantity from 1 to ${MAX_QUANTITY}, up to ${MAX_LINES} lines.`);
  const pin = await checkPin(db, input.pin);
  if (pin.status === "invalid") return fail(400, "invalid_pin", "Enter a 6-digit PIN code.");
  if (pin.status === "unserviceable") {
    return fail(422, "pin_not_serviceable", `We do not deliver to ${pin.pin} yet.`, {
      blockers: basket.map((line) => ({ sku: line.sku, code: "pin_not_serviceable", message: `Cannot ship to ${pin.pin}.` })),
    });
  }

  const packs = await sellablePacks(db, basket.map((line) => line.sku));
  const stock = await availableUnits(db, packs.map((pack) => pack.variantId), now);
  const blockers: Blocker[] = [];
  const priced: InternalLine[] = [];
  for (const line of basket) {
    const pack = packs.find((row) => row.sku === line.sku);
    const label = pack?.name ?? line.sku;
    if (!listedOnline(pack)) {
      blockers.push({ sku: line.sku, code: "not_available", message: `${line.sku} is not on sale.` });
      continue;
    }
    if (pack.sellingPricePaise == null || pack.priceRevision == null) {
      blockers.push({ sku: line.sku, code: "selling_price_pending", message: `${label} does not have a price yet.` });
      continue;
    }
    if (pack.taxRateBasisPoints == null) {
      blockers.push({ sku: line.sku, code: "tax_rate_pending", message: `${label} is not ready for online sale yet.` });
      continue;
    }
    if (!packShipsTo(pack.deliveryRules, pin.pin)) {
      blockers.push({ sku: line.sku, code: "pin_not_allowed", message: `${label} cannot be delivered to ${pin.pin}.` });
      continue;
    }
    const available = stock.get(pack.variantId) ?? 0;
    if (available < line.quantity) {
      blockers.push({
        sku: line.sku,
        code: available === 0 ? "sold_out" : "insufficient_stock",
        message: available === 0 ? `${label} is sold out.` : `Only ${available} of ${label} left.`,
        available,
      });
      continue;
    }
    const grossPaise = pack.sellingPricePaise * line.quantity;
    priced.push({
      variantId: pack.variantId,
      taxRateBasisPoints: pack.taxRateBasisPoints,
      sku: pack.sku,
      slug: pack.slug,
      name: pack.name,
      weightGrams: pack.weightGrams,
      quantity: line.quantity,
      unitPricePaise: pack.sellingPricePaise,
      mrpPaise: pack.mrpPaise,
      grossPaise,
      discountPaise: 0,
      taxPaise: 0,
      totalPaise: grossPaise,
      priceRevision: pack.priceRevision,
    });
  }
  if (blockers.length > 0) return fail(422, "not_purchasable", "Some packs in your basket cannot be bought right now.", { blockers });

  // Coupon. A code that does not apply is reported, and the quote goes ahead without it.
  const code = normaliseCoupon(input.couponCode);
  let coupon: Coupon | null = null;
  let couponMessage: string | null = null;
  if (code) {
    const [row] = await db.select().from(coupons).where(eq(sql`upper(${coupons.code})`, code)).limit(1);
    if (!row) couponMessage = "We do not recognise that code.";
    else {
      const result = couponDiscounts(row, priced, now);
      if (!result.ok) couponMessage = result.reason;
      else if (row.budgetPaise != null && (await discountGiven(db, row.code)) + result.discounts.reduce((sum, value) => sum + value, 0) > row.budgetPaise) {
        couponMessage = "This offer has ended.";
      } else {
        coupon = row;
        result.discounts.forEach((discount, index) => (priced[index].discountPaise = discount));
      }
    }
  }
  for (const line of priced) {
    line.totalPaise = line.grossPaise - line.discountPaise;
    line.taxPaise = includedTax(line.totalPaise, line.taxRateBasisPoints);
  }

  const merchandiseGrossPaise = priced.reduce((sum, line) => sum + line.grossPaise, 0);
  const discountPaise = priced.reduce((sum, line) => sum + line.discountPaise, 0);
  const taxPaise = priced.reduce((sum, line) => sum + line.taxPaise, 0);
  const shippingPaise = pin.feePaise;
  const grandTotalPaise = merchandiseGrossPaise - discountPaise + shippingPaise;
  const lines: QuoteLine[] = priced.map((line) => ({
    sku: line.sku,
    slug: line.slug,
    name: line.name,
    weightGrams: line.weightGrams,
    quantity: line.quantity,
    unitPricePaise: line.unitPricePaise,
    mrpPaise: line.mrpPaise,
    grossPaise: line.grossPaise,
    discountPaise: line.discountPaise,
    taxPaise: line.taxPaise,
    totalPaise: line.totalPaise,
    priceRevision: line.priceRevision,
  }));
  const body = {
    pin: pin.pin,
    delivery: { feePaise: pin.feePaise, etaDays: pin.etaDays },
    lines,
    coupon: code ? { code, applied: coupon != null, message: couponMessage } : null,
    merchandiseGrossPaise,
    discountPaise,
    shippingPaise,
    taxPaise,
    grandTotalPaise,
    currency: "INR" as const,
  };
  return {
    ok: true,
    ...body,
    quoteVersion: hashOf(body, 20),
    internal: { lines: priced, coupon, campaignId: coupon?.campaignId ?? null },
  };
}

/** The quote as sent to the browser. */
export function publicQuote(quote: InternalQuote): Quote {
  const rest: Partial<InternalQuote> = { ...quote };
  delete rest.internal;
  return rest as Quote;
}

/** For product pages: can each pack be bought online now, and how many are left. */
export async function packAvailability(db: Exec, skus: string[], now = new Date()): Promise<Map<string, { sellable: boolean; available: number }>> {
  const packs = await sellablePacks(db, skus);
  const stock = await availableUnits(db, packs.map((pack) => pack.variantId), now);
  return new Map(
    skus.map((sku) => {
      const pack = packs.find((row) => row.sku === sku);
      const sellable = Boolean(listedOnline(pack) && pack.sellingPricePaise != null && pack.taxRateBasisPoints != null);
      return [sku, { sellable, available: sellable && pack ? (stock.get(pack.variantId) ?? 0) : 0 }];
    }),
  );
}
