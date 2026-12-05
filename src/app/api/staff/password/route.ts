import { connection } from "next/server";
import { isSameOrigin, readStaffToken } from "@/lib/auth/request";
import { changePassword } from "@/lib/auth/staff";
import { catalogueResponse } from "@/lib/catalogue-http";
import { getDb } from "@/lib/db";
import { errorJson, readJson } from "@/lib/http";

/** Body: { currentPassword, newPassword } */
export async function POST(request: Request) {
  await connection();
  if (!isSameOrigin(request)) return errorJson(403, "cross_site", "This request came from another site.");
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = (body.value ?? {}) as { currentPassword?: unknown; newPassword?: unknown };
  if (typeof value.currentPassword !== "string" || typeof value.newPassword !== "string") {
    return errorJson(400, "invalid_fields", "Enter your current and new password.");
  }
  return catalogueResponse(await changePassword(await getDb(), readStaffToken(request), { currentPassword: value.currentPassword, newPassword: value.newPassword }));
}
