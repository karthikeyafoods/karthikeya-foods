import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { publishProduct } from "@/lib/catalogue-store";
import { readJson } from "@/lib/http";

/** Owner publishes a product text revision. Body: { revision } */
export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const auth = await requireStaff(request, "catalogue.publish");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const { slug } = await context.params;
  return catalogueResponse(await publishProduct(auth.db, auth.staff, slug, (body.value as { revision?: unknown }).revision));
}
