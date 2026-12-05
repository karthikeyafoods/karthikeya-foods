import { catalogueResponse } from "@/lib/catalogue-http";
import { noStore, orderAccess } from "@/lib/store/http";
import { customerOrderView, orderByReference } from "@/lib/store/orders";
import { preparePayment } from "@/lib/store/payments";

/** Pay or retry: checks the provider first, holds the stock again if needed, returns checkout details. */
export async function POST(request: Request, context: { params: Promise<{ reference: string }> }) {
  const access = await orderAccess(request, (await context.params).reference);
  if (!access.ok) return access.response;
  const result = await preparePayment(access.db, access.order);
  const order = await customerOrderView(access.db, (await orderByReference(access.db, access.order.reference))!);
  if (!result.ok) return catalogueResponse({ ...result, details: { order } });
  return Response.json({ ok: true, order, payment: result.checkout }, { headers: noStore });
}
