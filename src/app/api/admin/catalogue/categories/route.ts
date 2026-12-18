import { requireStaff } from "@/lib/auth/request";
import { listCategories, saveCategory } from "@/lib/catalogue-admin";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";

/** Every category, open and closed, with product counts. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "catalogue.view");
  if (!auth.ok) return auth.response;
  return Response.json({ categories: await listCategories(auth.db) }, { headers: { "cache-control": "no-store" } });
}

/** Add a category or subcategory. Body: { code, slug, name, nameTe?, description?, parentCode?, sortOrder? } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "catalogue.edit_content");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await saveCategory(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>, { create: true }), 201);
}
