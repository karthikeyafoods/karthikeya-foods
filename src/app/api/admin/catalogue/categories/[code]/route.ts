import { requireStaff } from "@/lib/auth/request";
import { saveCategory } from "@/lib/catalogue-admin";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";

/** Change a category. Body: any of { slug, name, nameTe, description, parentCode, sortOrder, active } */
export async function POST(request: Request, route: { params: Promise<{ code: string }> }) {
  const auth = await requireStaff(request, "catalogue.edit_content");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = { ...((body.value ?? {}) as Record<string, unknown>), code: (await route.params).code };
  return catalogueResponse(await saveCategory(auth.db, auth.staff, input, { create: false }));
}
