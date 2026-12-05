import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { savePackSettings } from "@/lib/store/admin";

/** GST rate, HSN code and delivery rules for a pack. Body: { taxRateBasisPoints?, hsnCode?, deliveryRules? } */
export async function POST(request: Request, route: { params: Promise<{ sku: string }> }) {
  const auth = await requireStaff(request, "catalogue.edit_prices");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await savePackSettings(auth.db, auth.staff, (await route.params).sku, (body.value ?? {}) as Record<string, unknown>));
}
