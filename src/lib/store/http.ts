/** Route-handler glue for the customer store. */
import { connection } from "next/server";
import { isSameOrigin } from "../auth/request";
import { getDb, type Db } from "../db";
import { errorJson, readJson } from "../http";
import { readCustomer, readCustomerToken, ownsOrder, type Customer } from "./customers";
import { orderByReference, verifyOrderToken, type OrderRow } from "./orders";

export type StoreContext = { ok: true; db: Db; customer: Customer | null } | { ok: false; response: Response };

/** Database, signed-in customer (if any), and a same-site check on writes. */
export async function storeContext(request: Request): Promise<StoreContext> {
  await connection();
  if (!isSameOrigin(request)) return { ok: false, response: errorJson(403, "cross_site", "This request came from another site.") };
  const db = await getDb();
  const customer = await readCustomer(db, readCustomerToken(request.headers.get("cookie")));
  return { ok: true, db, customer };
}

/**
 * The order, if this browser may see it: it holds the order token from
 * checkout or tracking (header `x-order-token`), or is signed in as its owner.
 * Unknown and forbidden look the same.
 */
export async function orderAccess(
  request: Request,
  reference: string,
): Promise<{ ok: true; db: Db; order: OrderRow; customer: Customer | null } | { ok: false; response: Response }> {
  const context = await storeContext(request);
  if (!context.ok) return context;
  const order = await orderByReference(context.db, reference);
  const allowed =
    order &&
    order.channel === "website" &&
    (verifyOrderToken(order.id, request.headers.get("x-order-token")) || (context.customer != null && ownsOrder(context.customer, order)));
  if (!allowed) return { ok: false, response: errorJson(404, "not_found", "We could not find that order. Track it with your order number and contact details.") };
  return { ok: true, db: context.db, order, customer: context.customer };
}

export async function jsonBody(request: Request): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; response: Response }> {
  const body = await readJson(request);
  if (!body.ok) return body;
  if (!body.value || typeof body.value !== "object" || Array.isArray(body.value)) {
    return { ok: false, response: errorJson(400, "invalid_fields", "Request body must be a JSON object.") };
  }
  return { ok: true, value: body.value as Record<string, unknown> };
}

export const noStore = { "cache-control": "no-store" };
