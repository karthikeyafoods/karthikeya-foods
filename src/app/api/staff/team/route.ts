import { randomBytes } from "node:crypto";
import { requireStaff } from "@/lib/auth/request";
import { validCounter, checkRoleGrant, createStaff, listStaff, resolveRoleKey } from "@/lib/auth/staff";
import { inArray } from "drizzle-orm";
import { locations } from "@/lib/db/schema";
import { errorJson, readJson } from "@/lib/http";
import { isUniqueViolation, normaliseEmail, normalisePhone } from "@/lib/store/common";

export async function GET(request: Request) {
  const auth = await requireStaff(request, "staff.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ staff: await listStaff(auth.db) }, { headers: { "cache-control": "no-store" } });
}

/** Adds an employee. Returns a temporary password once. Body: { email, name, role, phone?, locationIds? } (role: a role key). */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "staff.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = (body.value ?? {}) as { email?: unknown; name?: unknown; role?: unknown; phone?: unknown; counterId?: string | null; locationIds?: unknown };
  const email = normaliseEmail(value.email);
  const name = typeof value.name === "string" ? value.name.trim() : "";
  const roleKey = resolveRoleKey(value.role);
  const phone = typeof value.phone === "string" && value.phone.trim() ? normalisePhone(value.phone) : null;
  const locationIds = Array.isArray(value.locationIds) ? value.locationIds.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id)) : [];
  if (!email || !name || !roleKey) return errorJson(400, "invalid_fields", "Give an email, a name and a role.");
  if (typeof value.phone === "string" && value.phone.trim() && !phone) return errorJson(400, "invalid_fields", "Enter a 10-digit phone number.");
  if (value.counterId != null && !await validCounter(auth.db, value.counterId, locationIds)) return errorJson(400, "invalid_fields", "Choose a counter in one of the selected stores.");
  const refused = await checkRoleGrant(auth.db, auth.staff, roleKey, null);
  if (refused) return errorJson(refused.status, refused.code, refused.message);
  const found = locationIds.length ? await auth.db.select({ id: locations.id }).from(locations).where(inArray(locations.id, locationIds)) : [];
  if (found.length !== new Set(locationIds).size) return errorJson(400, "unknown_location", "One of those locations does not exist.");
  const temporaryPassword = randomBytes(12).toString("base64url");
  try {
    const staff = await createStaff(auth.db, { email, name, role: roleKey, phone, counterId: value.counterId, locationIds: [...new Set(locationIds)], password: temporaryPassword, temporary: true }, auth.staff);
    return Response.json({ ok: true, staff, temporaryPassword }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (isUniqueViolation(error)) return errorJson(409, "duplicate_email", "Someone on the team already uses that email.");
    throw error;
  }
}
