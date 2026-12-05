import { errorJson } from "@/lib/http";
import { noStore, orderAccess } from "@/lib/store/http";
import { customerOrderView, orderByReference } from "@/lib/store/orders";
import { GatewayError } from "@/lib/store/gateway";
import { syncPayment } from "@/lib/store/payments";

/** "Check payment status": ask the provider now. */
export async function POST(request: Request, context: { params: Promise<{ reference: string }> }) {
  const access = await orderAccess(request, (await context.params).reference);
  if (!access.ok) return access.response;
  let processing = false;
  try {
    processing = (await syncPayment(access.db, access.order)).authorizedPending;
  } catch (error) {
    if (!(error instanceof GatewayError)) throw error;
    return errorJson(502, "gateway_unavailable", "We could not reach the payment provider. Please try again in a minute.");
  }
  const order = await customerOrderView(access.db, (await orderByReference(access.db, access.order.reference))!);
  return Response.json({ ok: true, processing, order }, { headers: noStore });
}
