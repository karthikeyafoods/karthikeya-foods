import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { cancelUnpaidOrder } from "@/lib/store/fulfilment";

/** Owner cancels an unpaid order. Body: { reason } */
export async function POST(request: Request, route: { params: Promise<{ reference: string }> }) {
  const auth = await requireStaff(request, "orders.cancel");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await cancelUnpaidOrder(auth.db, auth.staff, (await route.params).reference, (body.value ?? {}) as Record<string, unknown>));
}
