import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { changeMaterialStock } from "@/lib/store/production";

/** Body: { kind: write_off | adjust, quantity, reason } */
export async function POST(request: Request, route: { params: Promise<{ code: string }> }) {
  const auth = await requireStaff(request, "production.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await changeMaterialStock(auth.db, auth.staff, (await route.params).code, input));
}
