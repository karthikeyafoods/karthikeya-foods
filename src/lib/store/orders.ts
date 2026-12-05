/**
 * Placing a website order (sign-off: Checkout, Orders).
 *
 * - The order is priced again on the server; a stale quote gets 409 and the new quote.
 * - The Idempotency-Key is bound to the request; a retry returns the same
 *   order, a different request with the same key is refused.
 * - Stock is held (lot rows locked) in the same transaction that creates the
 *   order, for HOLD_MINUTES while the customer pays.
 * - Each line keeps the price, MRP, discount, tax, price revision and cost
 *   version used, so later catalogue changes never rewrite it.
 * - The browser gets an order token (signed, expiring) to view and pay the
 *   order without an account.
 */
import { and, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { Db } from "../db";
import { costVersions, coupons, orderLines, orders, shipments } from "../db/schema";
import { env } from "../env";
import {
  Abort,
  fail,
  hashOf,
  hmac,
  isUniqueViolation,
  istDate,
  newOrderReference,
  normaliseEmail,
  normalisePhone,
  safeEqual,
  type Exec,
  type Failure,
} from "./common";
import { gateway } from "./gateway";
import { reserveForOrder } from "./inventory";
import { buildQuote, parseBasket, publicQuote, type Blocker, type Quote } from "./quote";
import { preparePayment, type CheckoutParams } from "./payments";

export type OrderRow = typeof orders.$inferSelect;

// ---------------------------------------------------------------- order tokens

const CHECKOUT_TOKEN_DAYS = 30;
export const TRACKING_TOKEN_HOURS = 24;

/** `<expiry seconds, base36>.<signature>`; bound to one order id. */
export function orderToken(orderId: string, ttlMs: number, now = Date.now()): string {
  const expires = Math.floor((now + ttlMs) / 1000).toString(36);
  return `${expires}.${hmac("order-token", `${orderId}.${expires}`)}`;
}

export function verifyOrderToken(orderId: string, token: string | null | undefined, now = Date.now()): boolean {
  if (!token) return false;
  const [expires, signature] = token.split(".");
  if (!expires || !signature) return false;
  const expiresMs = parseInt(expires, 36) * 1000;
  if (!Number.isFinite(expiresMs) || expiresMs < now) return false;
  return safeEqual(hmac("order-token", `${orderId}.${expires}`), signature);
}

export const checkoutTokenTtl = () => CHECKOUT_TOKEN_DAYS * 24 * 3600 * 1000;

// ---------------------------------------------------------------- input

export type CheckoutInput = {
  idempotencyKey: string | null;
  lines: unknown;
  pin: unknown;
  couponCode?: unknown;
  quoteVersion: unknown;
  contact: unknown;
  address: unknown;
  customerId?: string | null;
};

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(/\s+/g, " ");
  return trimmed && trimmed.length <= max ? trimmed : null;
}

type Parsed = {
  contact: { name: string; email: string; phone: string };
  address: { line1: string; line2: string | null; city: string; state: string; pin: string };
};

function parseContact(input: CheckoutInput): { ok: true; value: Parsed } | Failure {
  const contact = (input.contact ?? {}) as Record<string, unknown>;
  const address = (input.address ?? {}) as Record<string, unknown>;
  const problems: Record<string, string> = {};
  const name = text(contact.name, 100);
  const email = normaliseEmail(contact.email);
  const phone = normalisePhone(contact.phone);
  const line1 = text(address.line1, 200);
  const line2 = address.line2 == null || address.line2 === "" ? null : text(address.line2, 200);
  const city = text(address.city, 80);
  const state = text(address.state, 80);
  if (!name) problems.name = "Enter your name.";
  if (!email) problems.email = "Enter a valid email address.";
  if (!phone) problems.phone = "Enter a 10-digit Indian mobile number.";
  if (!line1) problems.line1 = "Enter the house and street.";
  if (address.line2 != null && address.line2 !== "" && !line2) problems.line2 = "Keep this line under 200 characters.";
  if (!city) problems.city = "Enter the town or city.";
  if (!state) problems.state = "Enter the state.";
  if (Object.keys(problems).length > 0) return fail(400, "invalid_fields", "Some details need fixing.", { fields: problems });
  return {
    ok: true,
    value: {
      contact: { name: name!, email: email!, phone: phone! },
      address: { line1: line1!, line2, city: city!, state: state!, pin: typeof input.pin === "string" ? input.pin.trim() : "" },
    },
  };
}

// ---------------------------------------------------------------- views

export async function orderLinesOf(db: Exec, orderId: string) {
  return db.select().from(orderLines).where(eq(orderLines.orderId, orderId));
}

/** What the customer (token holder, signed-in owner, or verified tracker) sees. */
export async function customerOrderView(db: Exec, order: OrderRow) {
  const lines = await orderLinesOf(db, order.id);
  const shipped = await db.select().from(shipments).where(eq(shipments.orderId, order.id)).orderBy(desc(shipments.dispatchedAt));
  const canPay = ["unpaid", "pending", "failed", "expired"].includes(order.paymentStatus) && order.fulfilmentStatus === "unfulfilled";
  return {
    reference: order.reference,
    placedAt: order.createdAt.toISOString(),
    paymentStatus: order.paymentStatus,
    fulfilmentStatus: order.fulfilmentStatus,
    refundStatus: order.refundStatus,
    holdExpiresAt: order.holdExpiresAt?.toISOString() ?? null,
    canPay,
    lastPaymentError: canPay ? order.lastPaymentError : null,
    lines: lines.map((line) => ({
      sku: line.sku,
      name: line.name,
      quantity: line.quantity,
      unitPricePaise: line.unitPricePaise,
      mrpPaise: line.mrpPaise,
      discountPaise: line.discountPaise,
      taxPaise: line.taxPaise,
      totalPaise: line.unitPricePaise * line.quantity - line.discountPaise,
    })),
    merchandiseGrossPaise: order.merchandiseGrossPaise,
    discountPaise: order.discountPaise,
    shippingPaise: order.shippingPaise,
    taxPaise: order.taxPaise,
    grandTotalPaise: order.grandTotalPaise,
    couponCode: order.couponCode,
    contactName: order.contactName,
    shippingAddress: order.shippingAddress,
    shipments: shipped.map((shipment) => ({
      carrier: shipment.carrier,
      trackingNumber: shipment.trackingNumber,
      trackingUrl: shipment.trackingUrl,
      dispatchedAt: shipment.dispatchedAt.toISOString(),
    })),
  };
}

export type CustomerOrderView = Awaited<ReturnType<typeof customerOrderView>>;

export async function orderByReference(db: Exec, reference: string): Promise<OrderRow | null> {
  const [row] = await db.select().from(orders).where(eq(orders.reference, reference.trim().toUpperCase())).limit(1);
  return row ?? null;
}

// ---------------------------------------------------------------- placing

export type PlaceResult =
  | { ok: true; status: 200 | 201; replayed: boolean; order: CustomerOrderView; orderToken: string; payment: CheckoutParams | null; paymentError: string | null }
  | (Failure & { blockers?: Blocker[]; quote?: Quote });

async function replay(db: Db, existing: OrderRow, payloadHash: string, now: Date): Promise<PlaceResult> {
  if (existing.idempotencyPayloadHash !== payloadHash) {
    return fail(409, "idempotency_conflict", "This checkout key was already used for a different order. Reload the checkout page.");
  }
  const payment = await preparePayment(db, existing, now);
  const fresh = (await orderByReference(db, existing.reference))!;
  return {
    ok: true,
    status: 200,
    replayed: true,
    order: await customerOrderView(db, fresh),
    orderToken: orderToken(existing.id, checkoutTokenTtl(), now.getTime()),
    payment: payment.ok ? payment.checkout : null,
    paymentError: payment.ok ? null : payment.message,
  };
}

export async function placeOrder(db: Db, input: CheckoutInput, now = new Date()): Promise<PlaceResult> {
  const key = input.idempotencyKey?.trim() ?? "";
  if (key.length < 8 || key.length > 100) return fail(400, "idempotency_key_required", "An Idempotency-Key header of 8 to 100 characters is required.");
  if (!gateway()) return fail(503, "payments_unavailable", "Online payment is not available right now. Please try again later.");
  const contact = parseContact(input);
  if (!contact.ok) return contact;
  const basket = parseBasket(input.lines);
  if (!basket) return fail(400, "invalid_fields", "Your basket could not be read. Please review it and try again.");
  if (typeof input.quoteVersion !== "string") return fail(400, "invalid_fields", "A quote version is required.");

  const payloadHash = hashOf({
    lines: basket,
    pin: contact.value.address.pin,
    couponCode: typeof input.couponCode === "string" ? input.couponCode.trim().toUpperCase() : null,
    quoteVersion: input.quoteVersion,
    contact: contact.value.contact,
    address: contact.value.address,
    customerId: input.customerId ?? null,
  });

  const [existing] = await db.select().from(orders).where(eq(orders.idempotencyKey, key)).limit(1);
  if (existing) return replay(db, existing, payloadHash, now);

  const holdExpiresAt = new Date(now.getTime() + env().holdMinutes * 60_000);
  let created: OrderRow;
  try {
    created = await db.transaction(async (tx) => {
      const quote = await buildQuote(tx, { lines: basket, pin: input.pin, couponCode: input.couponCode }, now);
      if (!quote.ok) throw new Abort(quote);
      if (quote.quoteVersion !== input.quoteVersion) {
        throw new Abort(fail(409, "quote_changed", "Prices, delivery or stock changed since you reviewed your order. Please check the new total.", { quote: publicQuote(quote) }));
      }
      if (quote.internal.coupon) {
        const used = await tx
          .update(coupons)
          .set({ usedCount: sql`${coupons.usedCount} + 1` })
          .where(and(eq(coupons.code, quote.internal.coupon.code), or(isNull(coupons.maxUses), sql`${coupons.usedCount} < ${coupons.maxUses}`)))
          .returning({ code: coupons.code });
        if (used.length === 0) throw new Abort(fail(409, "quote_changed", "That code has just been fully used.", { quote: publicQuote(quote) }));
      }
      const [order] = await tx
        .insert(orders)
        .values({
          reference: newOrderReference(),
          channel: "website",
          customerId: input.customerId ?? null,
          contactName: contact.value.contact.name,
          contactEmail: contact.value.contact.email,
          contactPhone: contact.value.contact.phone,
          shipPin: quote.pin,
          shippingAddress: { name: contact.value.contact.name, phone: contact.value.contact.phone, ...contact.value.address, pin: quote.pin },
          paymentStatus: "unpaid",
          merchandiseGrossPaise: quote.merchandiseGrossPaise,
          discountPaise: quote.discountPaise,
          shippingPaise: quote.shippingPaise,
          taxPaise: quote.taxPaise,
          grandTotalPaise: quote.grandTotalPaise,
          couponCode: quote.internal.coupon?.code ?? null,
          campaignId: quote.internal.campaignId,
          quoteVersion: quote.quoteVersion,
          idempotencyKey: key,
          idempotencyPayloadHash: payloadHash,
          saleDate: istDate(now),
          holdExpiresAt,
          paymentProvider: gateway()!.name,
        })
        .returning();

      const variantIds = quote.internal.lines.map((line) => line.variantId);
      const costs = await tx
        .select({ variantId: costVersions.variantId, version: costVersions.version, from: costVersions.effectiveFrom })
        .from(costVersions)
        .where(and(inArray(costVersions.variantId, variantIds), lte(costVersions.effectiveFrom, istDate(now))));
      const costFor = (variantId: string) =>
        costs.filter((row) => row.variantId === variantId).sort((a, b) => b.version - a.version)[0]?.version ?? null;

      await tx.insert(orderLines).values(
        quote.internal.lines.map((line) => ({
          orderId: order.id,
          variantId: line.variantId,
          sku: line.sku,
          name: line.name,
          quantity: line.quantity,
          unitPricePaise: line.unitPricePaise,
          mrpPaise: line.mrpPaise,
          discountPaise: line.discountPaise,
          taxPaise: line.taxPaise,
          priceRevision: line.priceRevision,
          costVersion: costFor(line.variantId),
        })),
      );

      const held = await reserveForOrder(tx, order.id, quote.internal.lines, holdExpiresAt, now);
      if (!held.ok) {
        const blockers = quote.internal.lines
          .filter((line) => held.shortVariantIds.includes(line.variantId))
          .map((line) => ({ sku: line.sku, code: "insufficient_stock", message: `${line.name} has just sold out.` }));
        throw new Abort(fail(409, "insufficient_stock", "Someone else has just bought the last of a pack in your basket.", { blockers }));
      }
      return order;
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure;
    if (isUniqueViolation(error)) {
      const [raced] = await db.select().from(orders).where(eq(orders.idempotencyKey, key)).limit(1);
      if (raced) return replay(db, raced, payloadHash, now);
    }
    throw error;
  }

  const payment = await preparePayment(db, created, now);
  const fresh = (await orderByReference(db, created.reference))!;
  return {
    ok: true,
    status: 201,
    replayed: false,
    order: await customerOrderView(db, fresh),
    orderToken: orderToken(created.id, checkoutTokenTtl(), now.getTime()),
    payment: payment.ok ? payment.checkout : null,
    paymentError: payment.ok ? null : payment.message,
  };
}
