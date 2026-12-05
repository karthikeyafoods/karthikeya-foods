import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { dispatchOrder } from "@/lib/store/fulfilment";

/** Dispatch from the planned lots. Body: { carrier?, trackingNumber?, trackingUrl? } */
export async function POST(request: Request, route: { params: Promise<{ reference: string }> }) {
  const auth = await requireStaff(request, "fulfilment.dispatch");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await dispatchOrder(auth.db, auth.staff, (await route.params).reference, (body.value ?? {}) as Record<string, unknown>));
}
