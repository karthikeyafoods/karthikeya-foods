import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { updateCoupon } from "@/lib/store/admin";

/** Body: { approve?: true (owner), active?: boolean } */
export async function POST(request: Request, route: { params: Promise<{ code: string }> }) {
  const auth = await requireStaff(request, "offers.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await updateCoupon(auth.db, auth.staff, (await route.params).code, (body.value ?? {}) as Record<string, unknown>));
}
