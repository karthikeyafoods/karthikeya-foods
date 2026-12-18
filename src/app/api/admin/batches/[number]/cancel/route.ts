import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { cancelBatch } from "@/lib/store/production";

/** Body: { reason }. Unused materials go back to their lots. */
export async function POST(request: Request, route: { params: Promise<{ number: string }> }) {
  const auth = await requireStaff(request, "production.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await cancelBatch(auth.db, auth.staff, (await route.params).number, input.reason));
}
