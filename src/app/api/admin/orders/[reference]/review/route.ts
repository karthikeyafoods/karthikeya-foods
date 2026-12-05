import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { resolveReview } from "@/lib/store/fulfilment";

/** Owner keeps an order that was paid late. Body: { note } */
export async function POST(request: Request, route: { params: Promise<{ reference: string }> }) {
  const auth = await requireStaff(request, "refunds.approve");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await resolveReview(auth.db, auth.staff, (await route.params).reference, (body.value ?? {}) as Record<string, unknown>));
}
