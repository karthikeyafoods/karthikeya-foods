import { errorJson } from "@/lib/http";
import { buyAgain } from "@/lib/store/customers";
import { noStore, storeContext } from "@/lib/store/http";

/** Past order lines at today's price and stock, for the customer to review. */
export async function GET(request: Request, route: { params: Promise<{ reference: string }> }) {
  const context = await storeContext(request);
  if (!context.ok) return context.response;
  if (!context.customer) return errorJson(401, "signed_out", "Please sign in.");
  const lines = await buyAgain(context.db, context.customer, (await route.params).reference);
  if (!lines) return errorJson(404, "not_found", "We could not find that order in your account.");
  return Response.json({ ok: true, lines }, { headers: noStore });
}
