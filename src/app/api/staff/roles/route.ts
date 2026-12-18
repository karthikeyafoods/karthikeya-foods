import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { createRole, listRoles } from "@/lib/store/access";

/** Roles, their permissions and the permission catalogue (for the matrix and for assigning roles). */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "staff.manage");
  if (!auth.ok) return auth.response;
  return Response.json(await listRoles(auth.db, auth.staff), { headers: { "cache-control": "no-store" } });
}

/** Body: { key, name, description?, locationScope?, permissions? }. Adds a custom role. */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "roles.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await createRole(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>), 201);
}
