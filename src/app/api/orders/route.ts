import { catalogueResponse } from "@/lib/catalogue-http";
import { jsonBody, storeContext } from "@/lib/store/http";
import { placeOrder } from "@/lib/store/orders";

/**
 * Place a website order. Header: Idempotency-Key.
 * Body: { lines, pin, couponCode?, quoteVersion, contact: { name, email, phone }, address: { line1, line2?, city, state } }
 */
export async function POST(request: Request) {
  const context = await storeContext(request);
  if (!context.ok) return context.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const result = await placeOrder(context.db, {
    idempotencyKey: request.headers.get("idempotency-key"),
    lines: body.value.lines,
    pin: body.value.pin,
    couponCode: body.value.couponCode,
    quoteVersion: body.value.quoteVersion,
    contact: body.value.contact,
    address: body.value.address,
    customerId: context.customer?.id ?? null,
  });
  return catalogueResponse(result, result.ok ? result.status : 200);
}
