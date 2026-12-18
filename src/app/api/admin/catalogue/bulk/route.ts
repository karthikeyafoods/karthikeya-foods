import { requireStaff } from "@/lib/auth/request";
import { bulkUpdateProducts } from "@/lib/catalogue-admin";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";

/** Same change to many products. Body: { slugs: string[], changes: { categoryCode?, featured?, bestseller?, availableOnline?, availableInStore?, archive? } } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "catalogue.edit_content");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await bulkUpdateProducts(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>));
}
