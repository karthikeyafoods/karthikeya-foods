import { requireStaff } from "@/lib/auth/request";
import { saveProductSettings } from "@/lib/catalogue-admin";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";

/** Category, featured, bestseller and where it is sold. Body: { categoryCode?, featured?, bestseller?, availableOnline?, availableInStore? } */
export async function POST(request: Request, route: { params: Promise<{ slug: string }> }) {
  const auth = await requireStaff(request, "catalogue.edit_content");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await saveProductSettings(auth.db, auth.staff, (await route.params).slug, (body.value ?? {}) as Record<string, unknown>));
}
