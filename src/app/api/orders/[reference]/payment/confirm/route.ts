import { catalogueResponse } from "@/lib/catalogue-http";
import { jsonBody, noStore, orderAccess } from "@/lib/store/http";
import { customerOrderView, orderByReference } from "@/lib/store/orders";
import { confirmCheckout } from "@/lib/store/payments";

/** The checkout window reports a payment. Body: { providerOrderId, paymentId, signature } */
export async function POST(request: Request, context: { params: Promise<{ reference: string }> }) {
  const access = await orderAccess(request, (await context.params).reference);
  if (!access.ok) return access.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const result = await confirmCheckout(access.db, access.order, body.value);
  if (!result.ok) return catalogueResponse(result);
  const order = await customerOrderView(access.db, (await orderByReference(access.db, access.order.reference))!);
  return Response.json({ ok: true, processing: result.processing, order }, { headers: noStore });
}
