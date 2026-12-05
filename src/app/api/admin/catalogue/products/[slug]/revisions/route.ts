import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { draftProduct } from "@/lib/catalogue-store";
import { readJson } from "@/lib/http";

/** Save product text as a new draft. Body: { baseRevision, content: { name?, description?, ingredients?, allergens?, storage?, aliases?, packText? } } */
export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const auth = await requireStaff(request, "catalogue.edit_content");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const { slug } = await context.params;
  const value = body.value as { baseRevision?: unknown; content?: unknown };
  return catalogueResponse(await draftProduct(auth.db, auth.staff, slug, value), 201);
}
