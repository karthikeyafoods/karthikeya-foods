import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { draftPrice } from "@/lib/catalogue-store";
import { readJson } from "@/lib/http";

/**
 * Save a price change as a draft. Body: { baseRevision (null if none yet),
 * mrpPaise?, sellingPricePaise?, tradeRatePaise?, note? }. Integer paise only.
 */
export async function POST(request: Request, context: { params: Promise<{ sku: string }> }) {
  const auth = await requireStaff(request, "catalogue.edit_prices");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const { sku } = await context.params;
  return catalogueResponse(await draftPrice(auth.db, auth.staff, sku, body.value as Parameters<typeof draftPrice>[3]), 201);
}
