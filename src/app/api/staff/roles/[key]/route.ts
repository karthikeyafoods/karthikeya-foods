import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { updateRole } from "@/lib/store/access";

/** Body: { name?, description?, locationScope?, permissions?, archived?, reason? }. Edits a role's permissions (the matrix). */
export async function POST(request: Request, route: { params: Promise<{ key: string }> }) {
  const auth = await requireStaff(request, "roles.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await updateRole(auth.db, auth.staff, (await route.params).key, (body.value ?? {}) as Record<string, unknown>));
}
