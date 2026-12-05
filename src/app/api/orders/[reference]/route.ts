import { customerOrderView } from "@/lib/store/orders";
import { noStore, orderAccess } from "@/lib/store/http";

/** One order, for the browser that placed it, a verified tracker, or its signed-in owner. */
export async function GET(request: Request, context: { params: Promise<{ reference: string }> }) {
  const access = await orderAccess(request, (await context.params).reference);
  if (!access.ok) return access.response;
  return Response.json({ ok: true, order: await customerOrderView(access.db, access.order) }, { headers: noStore });
}
