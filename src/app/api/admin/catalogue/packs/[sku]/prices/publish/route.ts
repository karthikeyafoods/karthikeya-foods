import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { publishPrice } from "@/lib/catalogue-store";
import { readJson } from "@/lib/http";

/** Owner publishes a price revision. Body: { revision } */
export async function POST(request: Request, context: { params: Promise<{ sku: string }> }) {
  const auth = await requireStaff(request, "catalogue.publish");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const { sku } = await context.params;
  return catalogueResponse(await publishPrice(auth.db, auth.staff, sku, (body.value as { revision?: unknown }).revision));
}
