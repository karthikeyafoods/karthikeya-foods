import { requireStaff } from "@/lib/auth/request";
import { duplicateProduct } from "@/lib/catalogue-admin";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";

/** Copy a product as a new draft. Body: { slug, name, skus?: { [oldSku]: newSku } } */
export async function POST(request: Request, route: { params: Promise<{ slug: string }> }) {
  const auth = await requireStaff(request, "catalogue.edit_content");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await duplicateProduct(auth.db, auth.staff, (await route.params).slug, (body.value ?? {}) as Record<string, unknown>), 201);
}
