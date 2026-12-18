/**
 * Customer access (sign-off: Accounts, Order tracking).
 *
 * - Guests track an order with its number plus the email used at checkout
 *   (by email only until an SMS provider is set up). A one-time code goes to
 *   that recorded email; the reply is the
 *   same whether or not the details matched, so order numbers cannot be probed.
 * - Accounts sign in with a one-time code by email; no passwords.
 * - Codes are 6 digits, expire in 10 minutes, allow 5 tries, and only an
 *   HMAC of each is stored. At most 3 codes per contact per 15 minutes.
 */
import { randomInt, randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { newToken, sha256 } from "../auth/crypto";
import type { Db } from "../db";
import { addresses, customerCodes, customerSessions, customers, favourites, orderLines, orders, productRevisions, products } from "../db/schema";
import { env } from "../env";
import { fail, hmac, isPin, normaliseEmail, normalisePhone, safeEqual, type Exec, type Failure } from "./common";
import { availableUnits } from "./inventory";
import { queueMessage } from "./jobs";
import { customerOrderView, orderToken, TRACKING_TOKEN_HOURS, type OrderRow } from "./orders";
import { listedOnline, sellablePacks } from "./quote";

export const CODE_MINUTES = 10;
export const CODE_ATTEMPTS = 5;
const SEND_LIMIT = 3;
const SEND_WINDOW_MINUTES = 15;
export const CUSTOMER_SESSION_DAYS = 30;

const codeHash = (id: string, code: string) => hmac("customer-code", `${id}:${code}`);

async function issueCode(
  db: Exec,
  purpose: "sign_in" | "track_order",
  destination: string,
  orderId: string | null,
  now: Date,
): Promise<{ id: string; code: string } | null> {
  const since = new Date(now.getTime() - SEND_WINDOW_MINUTES * 60_000);
  const [{ recent }] = await db
    .select({ recent: sql<number>`count(*)::int` })
    .from(customerCodes)
    .where(and(eq(customerCodes.purpose, purpose), eq(customerCodes.destination, destination), gt(customerCodes.createdAt, since)));
  if (recent >= SEND_LIMIT) return null;
  const id = randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.insert(customerCodes).values({
    id,
    purpose,
    destination,
    orderId,
    codeHash: codeHash(id, code),
    expiresAt: new Date(now.getTime() + CODE_MINUTES * 60_000),
    createdAt: now,
  });
  return { id, code };
}

async function redeemCode(db: Db, purpose: "sign_in" | "track_order", challengeId: unknown, code: unknown, now: Date) {
  if (typeof challengeId !== "string" || !/^[0-9a-f-]{36}$/.test(challengeId) || typeof code !== "string" || !/^\d{6}$/.test(code.trim())) return null;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(customerCodes)
      .where(and(eq(customerCodes.id, challengeId), eq(customerCodes.purpose, purpose)))
      .for("update");
    if (!row || row.usedAt || row.expiresAt < now || row.attempts >= CODE_ATTEMPTS) return null;
    const matches = safeEqual(codeHash(row.id, code.trim()), row.codeHash);
    await tx
      .update(customerCodes)
      .set(matches ? { attempts: row.attempts + 1, usedAt: now } : { attempts: row.attempts + 1 })
      .where(eq(customerCodes.id, row.id));
    return matches ? row : null;
  });
}

const GENERIC_SENT = "If those details match, we have sent a 6-digit code. It expires in 10 minutes.";
const GENERIC_FAILED = "That code is not right or has expired. Please request a new one.";

// ---------------------------------------------------------------- order tracking (guests)

export async function requestTrackingCode(
  db: Db,
  input: { reference?: unknown; contact?: unknown },
  now = new Date(),
): Promise<{ ok: true; challengeId: string; message: string } | Failure> {
  const reference = typeof input.reference === "string" ? input.reference.trim().toUpperCase() : "";
  const email = normaliseEmail(input.contact);
  // Codes go by email only until an SMS provider is set up; a mobile number is refused plainly.
  if (!email && normalisePhone(input.contact)) {
    return fail(400, "email_required", "We can only send tracking codes by email for now. Enter the email address you used at checkout.");
  }
  if (!/^KF-[A-Z0-9]{4,12}$/.test(reference) || !email) {
    return fail(400, "invalid_fields", "Enter your order number (it starts with KF-) and the email address used at checkout.");
  }
  const [order] = await db.select().from(orders).where(eq(orders.reference, reference)).limit(1);
  if (order && order.contactEmail === email) {
    const destination = email;
    const issued = await issueCode(db, "track_order", destination, order.id, now);
    if (issued) {
      await queueMessage(db, {
        channel: "email",
        destination,
        template: "track_code",
        orderId: order.id,
        summary: `Order tracking code for ${order.reference}.`,
        code: issued.code,
      }, undefined, now);
      return { ok: true, challengeId: issued.id, message: GENERIC_SENT };
    }
  }
  return { ok: true, challengeId: randomUUID(), message: GENERIC_SENT };
}

export async function verifyTrackingCode(
  db: Db,
  input: { challengeId?: unknown; code?: unknown },
  now = new Date(),
): Promise<{ ok: true; reference: string; orderToken: string } | Failure> {
  const row = await redeemCode(db, "track_order", input.challengeId, input.code, now);
  if (!row?.orderId) return fail(401, "verification_failed", GENERIC_FAILED);
  const [order] = await db.select().from(orders).where(eq(orders.id, row.orderId));
  return { ok: true, reference: order.reference, orderToken: orderToken(order.id, TRACKING_TOKEN_HOURS * 3600_000, now.getTime()) };
}

// ---------------------------------------------------------------- accounts

export type Customer = typeof customers.$inferSelect;

export function customerCookieName(): string {
  return env().secureCookies ? "__Host-kf_customer" : "kf_customer";
}

export function customerCookie(token: string | null): string {
  const parts = [
    `${customerCookieName()}=${token ? encodeURIComponent(token) : ""}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${token ? CUSTOMER_SESSION_DAYS * 86_400 : 0}`,
  ];
  if (env().secureCookies) parts.push("Secure");
  return parts.join("; ");
}

export function readCustomerToken(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  const name = customerCookieName();
  for (const part of cookieHeader.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export async function requestSignInCode(db: Db, emailInput: unknown, now = new Date()): Promise<{ ok: true; challengeId: string; message: string } | Failure> {
  const email = normaliseEmail(emailInput);
  if (!email) return fail(400, "invalid_fields", "Enter a valid email address.");
  const issued = await issueCode(db, "sign_in", email, null, now);
  if (!issued) return { ok: true, challengeId: randomUUID(), message: GENERIC_SENT };
  await queueMessage(db, { channel: "email", destination: email, template: "sign_in_code", orderId: null, summary: "Sign-in code for your Karthikeya Foods account.", code: issued.code }, undefined, now);
  return { ok: true, challengeId: issued.id, message: "We have sent a 6-digit code to your email. It expires in 10 minutes." };
}

export async function verifySignInCode(
  db: Db,
  input: { challengeId?: unknown; code?: unknown },
  now = new Date(),
): Promise<{ ok: true; token: string; customer: Customer } | Failure> {
  const row = await redeemCode(db, "sign_in", input.challengeId, input.code, now);
  if (!row) return fail(401, "verification_failed", GENERIC_FAILED);
  await db.insert(customers).values({ email: row.destination }).onConflictDoNothing({ target: customers.email });
  const [customer] = await db.select().from(customers).where(eq(customers.email, row.destination));
  const token = newToken();
  await db.insert(customerSessions).values({
    tokenHash: sha256(token),
    customerId: customer.id,
    expiresAt: new Date(now.getTime() + CUSTOMER_SESSION_DAYS * 86_400_000),
  });
  return { ok: true, token, customer };
}

export async function readCustomer(db: Exec, token: string | null, now = new Date()): Promise<Customer | null> {
  if (!token) return null;
  const [row] = await db
    .select({ customer: customers })
    .from(customerSessions)
    .innerJoin(customers, eq(customers.id, customerSessions.customerId))
    .where(and(eq(customerSessions.tokenHash, sha256(token)), isNull(customerSessions.revokedAt), gt(customerSessions.expiresAt, now)))
    .limit(1);
  return row?.customer ?? null;
}

export async function signOutCustomer(db: Exec, token: string | null): Promise<void> {
  if (!token) return;
  await db.update(customerSessions).set({ revokedAt: new Date() }).where(eq(customerSessions.tokenHash, sha256(token)));
}

/** An order belongs to a customer if it was placed signed in, or with their verified email. */
export function ownsOrder(customer: Customer, order: OrderRow): boolean {
  return order.customerId === customer.id || (customer.email != null && order.contactEmail === customer.email);
}

const ownedOrders = (customer: Customer) =>
  customer.email ? or(eq(orders.customerId, customer.id), eq(orders.contactEmail, customer.email)) : eq(orders.customerId, customer.id);

export async function accountView(db: Exec, customer: Customer) {
  const orderRows = await db
    .select()
    .from(orders)
    .where(and(eq(orders.channel, "website"), ownedOrders(customer)))
    .orderBy(desc(orders.createdAt))
    .limit(50);
  const saved = await db.select().from(addresses).where(eq(addresses.customerId, customer.id)).orderBy(desc(addresses.createdAt));
  const favs = await db
    .select({ slug: products.slug, name: productRevisions.name, state: products.publishState })
    .from(favourites)
    .innerJoin(products, eq(products.id, favourites.productId))
    .leftJoin(productRevisions, and(eq(productRevisions.productId, products.id), eq(productRevisions.revision, products.publishedRevision)))
    .where(eq(favourites.customerId, customer.id));
  return {
    email: customer.email,
    name: customer.name,
    orders: orderRows.map((order) => ({
      reference: order.reference,
      placedAt: order.createdAt.toISOString(),
      paymentStatus: order.paymentStatus,
      fulfilmentStatus: order.fulfilmentStatus,
      refundStatus: order.refundStatus,
      grandTotalPaise: order.grandTotalPaise,
    })),
    addresses: saved.map((row) => ({ id: row.id, label: row.label, line1: row.line1, line2: row.line2, city: row.city, state: row.state, pin: row.pin, phone: row.phone })),
    favourites: favs.filter((row) => row.state === "published" && row.name).map((row) => ({ slug: row.slug, name: row.name! })),
  };
}

export async function customerOrder(db: Exec, customer: Customer, reference: string) {
  const [order] = await db.select().from(orders).where(eq(orders.reference, reference.trim().toUpperCase())).limit(1);
  if (!order || !ownsOrder(customer, order)) return null;
  return order;
}

export async function saveAddress(db: Exec, customer: Customer, input: Record<string, unknown>): Promise<{ ok: true; id: string } | Failure> {
  const clean = (value: unknown, max: number) => (typeof value === "string" && value.trim() && value.trim().length <= max ? value.trim() : null);
  const row = {
    label: clean(input.label, 40),
    line1: clean(input.line1, 200),
    line2: clean(input.line2, 200),
    city: clean(input.city, 80),
    state: clean(input.state, 80),
    pin: typeof input.pin === "string" ? input.pin.trim() : "",
    phone: input.phone ? normalisePhone(input.phone) : null,
  };
  if (!row.line1 || !row.city || !row.state || !isPin(row.pin) || (input.phone && !row.phone)) {
    return fail(400, "invalid_fields", "An address needs a street, town, state and a 6-digit PIN (and a valid mobile, if given).");
  }
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(addresses).where(eq(addresses.customerId, customer.id));
  if (count >= 10) return fail(422, "too_many", "You can save up to 10 addresses.");
  const [created] = await db
    .insert(addresses)
    .values({ customerId: customer.id, label: row.label, line1: row.line1, line2: row.line2, city: row.city, state: row.state, pin: row.pin, phone: row.phone })
    .returning({ id: addresses.id });
  return { ok: true, id: created.id };
}

export async function deleteAddress(db: Exec, customer: Customer, id: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return;
  await db.delete(addresses).where(and(eq(addresses.id, id), eq(addresses.customerId, customer.id)));
}

export async function setFavourite(db: Exec, customer: Customer, slug: unknown, on: boolean): Promise<{ ok: true } | Failure> {
  if (typeof slug !== "string") return fail(400, "invalid_fields", "Which product?");
  const [product] = await db.select({ id: products.id }).from(products).where(and(eq(products.slug, slug), eq(products.publishState, "published"))).limit(1);
  if (!product) return fail(404, "not_found", "No product with that name.");
  if (on) await db.insert(favourites).values({ customerId: customer.id, productId: product.id }).onConflictDoNothing();
  else await db.delete(favourites).where(and(eq(favourites.customerId, customer.id), eq(favourites.productId, product.id)));
  return { ok: true };
}

/**
 * Buy again: the packs from a past order at today's price and stock. The
 * customer sees what changed before anything goes in the basket.
 */
export async function buyAgain(db: Exec, customer: Customer, reference: string, now = new Date()) {
  const order = await customerOrder(db, customer, reference);
  if (!order) return null;
  const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, order.id));
  const packs = await sellablePacks(db, lines.map((line) => line.sku));
  const stock = await availableUnits(db, packs.map((pack) => pack.variantId), now);
  return lines.map((line) => {
    const pack = packs.find((row) => row.sku === line.sku);
    const onSale = listedOnline(pack) && pack.sellingPricePaise != null && pack.taxRateBasisPoints != null;
    const available = onSale ? (stock.get(pack.variantId) ?? 0) : 0;
    const currentUnitPricePaise = onSale ? pack.sellingPricePaise : null;
    const status = !onSale || available === 0 ? "unavailable" : available < line.quantity ? "limited" : currentUnitPricePaise !== line.unitPricePaise ? "price_changed" : "same";
    return {
      sku: line.sku,
      name: pack?.name ?? line.name,
      slug: pack?.slug ?? null,
      quantity: line.quantity,
      suggestedQuantity: Math.min(line.quantity, available),
      previousUnitPricePaise: line.unitPricePaise,
      currentUnitPricePaise,
      available,
      status,
    };
  });
}

export { customerOrderView };
