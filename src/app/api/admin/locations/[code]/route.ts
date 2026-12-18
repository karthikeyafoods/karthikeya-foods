import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { updateLocation } from "@/lib/store/locations";

/** Body: any location field, or { active: false } to close it. */
export async function POST(request: Request, route: { params: Promise<{ code: string }> }) {
  const auth = await requireStaff(request, "locations.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await updateLocation(auth.db, auth.staff, (await route.params).code, (body.value ?? {}) as Record<string, unknown>));
}
