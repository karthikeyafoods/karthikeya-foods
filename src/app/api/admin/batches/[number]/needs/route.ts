import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { batchNeeds } from "@/lib/store/production";

/** What a batch needs against usable stock. */
export async function GET(request: Request, route: { params: Promise<{ number: string }> }) {
  const auth = await requireStaff(request, "production.recipes");
  if (!auth.ok) return auth.response;
  const needs = await batchNeeds(auth.db, (await route.params).number);
  if (!needs) return catalogueResponse({ ok: false, status: 404, code: "not_found", message: "No batch with that number." });
  return Response.json({ needs }, { headers: { "cache-control": "no-store" } });
}
