import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { changeLotStock } from "@/lib/store/inventory";

/** Write off or adjust a lot's count. Body: { kind: "write_off" | "adjust", quantity, reason } */
export async function POST(request: Request, route: { params: Promise<{ code: string }> }) {
  const auth = await requireStaff(request, "inventory.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await changeLotStock(auth.db, auth.staff, (await route.params).code, (body.value ?? {}) as Record<string, unknown>));
}
