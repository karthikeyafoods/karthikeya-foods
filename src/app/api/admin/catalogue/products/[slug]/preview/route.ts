import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { previewProduct } from "@/lib/catalogue-store";

/** How the product page would look with a draft, beside what is live now. ?revision= picks a text revision. */
export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const auth = await requireStaff(request, "catalogue.view");
  if (!auth.ok) return auth.response;
  const { slug } = await context.params;
  const raw = new URL(request.url).searchParams.get("revision");
  const revision = raw && /^\d+$/.test(raw) ? Number(raw) : null;
  return catalogueResponse(await previewProduct(auth.db, slug, revision));
}
