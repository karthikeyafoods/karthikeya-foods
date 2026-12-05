import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { rollback } from "@/lib/catalogue-store";
import { readJson } from "@/lib/http";

/** Owner restores the previously published text (or unpublishes). Body: { reason } */
export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const auth = await requireStaff(request, "catalogue.publish");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const { slug } = await context.params;
  return catalogueResponse(await rollback(auth.db, auth.staff, "product", slug, (body.value as { reason?: unknown }).reason));
}
