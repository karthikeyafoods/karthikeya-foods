import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { decidePurchaseOrder } from "@/lib/store/purchasing";

/** Body: { action: approve | cancel, reason? } */
export async function POST(request: Request, route: { params: Promise<{ number: string }> }) {
  const auth = await requireStaff(request, "purchases.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await decidePurchaseOrder(auth.db, auth.staff, (await route.params).number, input));
}
