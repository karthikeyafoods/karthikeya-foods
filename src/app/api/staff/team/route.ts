import { randomBytes } from "node:crypto";
import { requireStaff } from "@/lib/auth/request";
import { createStaff, listStaff } from "@/lib/auth/staff";
import { errorJson, readJson } from "@/lib/http";
import { STAFF_ROLES, type StaffRole } from "@/lib/roles";
import { isUniqueViolation, normaliseEmail } from "@/lib/store/common";

export async function GET(request: Request) {
  const auth = await requireStaff(request, "staff.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ staff: await listStaff(auth.db) }, { headers: { "cache-control": "no-store" } });
}

/** Owner adds a team member. Returns a temporary password once. Body: { email, name, role } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "staff.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = (body.value ?? {}) as { email?: unknown; name?: unknown; role?: unknown };
  const email = normaliseEmail(value.email);
  const name = typeof value.name === "string" ? value.name.trim() : "";
  if (!email || !name || !STAFF_ROLES.includes(value.role as StaffRole)) {
    return errorJson(400, "invalid_fields", `Give an email, a name and a role (${STAFF_ROLES.join(", ")}).`);
  }
  const temporaryPassword = randomBytes(12).toString("base64url");
  try {
    const staff = await createStaff(auth.db, { email, name, role: value.role as StaffRole, password: temporaryPassword, temporary: true }, auth.staff);
    return Response.json({ ok: true, staff, temporaryPassword }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (isUniqueViolation(error)) return errorJson(409, "duplicate_email", "Someone on the team already uses that email.");
    throw error;
  }
}
