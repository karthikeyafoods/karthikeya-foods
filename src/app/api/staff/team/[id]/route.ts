import { requireStaff } from "@/lib/auth/request";
import { updateStaff } from "@/lib/auth/staff";
import { catalogueResponse } from "@/lib/catalogue-http";
import { errorJson, readJson } from "@/lib/http";
import { normalisePhone } from "@/lib/store/common";

/**
 * Body: { role?, locationIds?, phone?, disabled?, resetAccess? }. role is a role key.
 * resetAccess returns a new temporary password and clears the authenticator.
 */
export async function POST(request: Request, route: { params: Promise<{ id: string }> }) {
  const auth = await requireStaff(request, "staff.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = (body.value ?? {}) as { role?: unknown; disabled?: unknown; resetAccess?: unknown; counterId?: string | null; locationIds?: unknown; phone?: unknown };
  const id = (await route.params).id;
  if (!/^[0-9a-f-]{36}$/.test(id)) return errorJson(404, "not_found", "No such team member.");
  if (value.role !== undefined && typeof value.role !== "string") return errorJson(400, "invalid_fields", "Choose one of the current roles.");
  if (value.locationIds !== undefined && (!Array.isArray(value.locationIds) || value.locationIds.some((item) => typeof item !== "string" || !/^[0-9a-f-]{36}$/.test(item)))) {
    return errorJson(400, "invalid_fields", "locationIds is a list of location ids.");
  }
  let phone: string | null | undefined;
  if (value.phone !== undefined) {
    phone = typeof value.phone === "string" && value.phone.trim() ? normalisePhone(value.phone) : null;
    if (typeof value.phone === "string" && value.phone.trim() && !phone) return errorJson(400, "invalid_fields", "Enter a 10-digit phone number.");
  }
  const result = await updateStaff(auth.db, auth.staff, id, {
    role: value.role as string | undefined,
    disabled: typeof value.disabled === "boolean" ? value.disabled : undefined,
    resetAccess: value.resetAccess === true,
    counterId: value.counterId,
    locationIds: value.locationIds as string[] | undefined,
    phone,
  });
  return catalogueResponse(result);
}
