import { requireStaff } from "@/lib/auth/request";
import { savePackDetails } from "@/lib/catalogue-admin";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";

/** Body: any of { barcode, label, availableOnline, availableInStore, minStockAlert, archived } */
export async function POST(request: Request, route: { params: Promise<{ sku: string }> }) {
  const auth = await requireStaff(request, "catalogue.edit_content");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await savePackDetails(auth.db, auth.staff, (await route.params).sku, (body.value ?? {}) as Record<string, unknown>));
}
