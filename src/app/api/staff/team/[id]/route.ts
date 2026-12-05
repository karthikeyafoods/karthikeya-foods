import { requireStaff } from "@/lib/auth/request";
import { updateStaff } from "@/lib/auth/staff";
import { catalogueResponse } from "@/lib/catalogue-http";
import { errorJson, readJson } from "@/lib/http";
import { STAFF_ROLES, type StaffRole } from "@/lib/roles";

/** Body: { role?, disabled?, resetAccess? }. resetAccess returns a new temporary password and clears the authenticator. */
export async function POST(request: Request, route: { params: Promise<{ id: string }> }) {
  const auth = await requireStaff(request, "staff.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = (body.value ?? {}) as { role?: unknown; disabled?: unknown; resetAccess?: unknown };
  if (value.role !== undefined && !STAFF_ROLES.includes(value.role as StaffRole)) return errorJson(400, "invalid_fields", "Unknown role.");
  const id = (await route.params).id;
  if (!/^[0-9a-f-]{36}$/.test(id)) return errorJson(404, "not_found", "No such team member.");
  const result = await updateStaff(auth.db, auth.staff, id, {
    role: value.role as StaffRole | undefined,
    disabled: typeof value.disabled === "boolean" ? value.disabled : undefined,
    resetAccess: value.resetAccess === true,
  });
  return catalogueResponse(result);
}
