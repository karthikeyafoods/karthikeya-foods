import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { saveRecipe } from "@/lib/store/production";

/** Save a new draft version. Body: { yieldGrams, lines: [{ materialCode, quantity }], method?, note? } */
export async function POST(request: Request, route: { params: Promise<{ slug: string }> }) {
  const auth = await requireStaff(request, "production.recipes");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await saveRecipe(auth.db, auth.staff, (await route.params).slug, input), 201);
}
