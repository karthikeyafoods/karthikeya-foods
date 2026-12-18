import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { decideBatch } from "@/lib/store/production";

/** Quality release or rejection. Body: { release: boolean, note? }. Not by the person who completed it. */
export async function POST(request: Request, route: { params: Promise<{ number: string }> }) {
  const auth = await requireStaff(request, "production.approve");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await decideBatch(auth.db, auth.staff, (await route.params).number, input));
}
