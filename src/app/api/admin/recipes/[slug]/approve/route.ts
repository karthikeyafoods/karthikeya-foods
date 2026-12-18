import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { approveRecipe } from "@/lib/store/production";

/** Body: { version }. Not the author (Super Admin excepted). */
export async function POST(request: Request, route: { params: Promise<{ slug: string }> }) {
  const auth = await requireStaff(request, "production.approve");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await approveRecipe(auth.db, auth.staff, (await route.params).slug, input.version));
}
