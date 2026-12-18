import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { decideMaterialLot } from "@/lib/store/production";

/** Quality check. Body: { release: boolean, note? } (a note is required to reject). */
export async function POST(request: Request, route: { params: Promise<{ code: string }> }) {
  const auth = await requireStaff(request, "production.approve");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await decideMaterialLot(auth.db, auth.staff, (await route.params).code, input));
}
