import { connection } from "next/server";
import { isSameOrigin, readStaffToken, staffCookie } from "@/lib/auth/request";
import { verifyMfa } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { errorJson, readJson } from "@/lib/http";

export async function POST(request: Request) {
  await connection();
  if (!isSameOrigin(request)) return errorJson(403, "cross_site", "This request came from another site.");
  const token = readStaffToken(request);
  if (!token) return errorJson(401, "session_expired", "Sign in again.");
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const code = (body.value as { code?: unknown }).code;
  if (typeof code !== "string") {
    return errorJson(400, "invalid_fields", "Enter the 6-digit code from your authenticator app.", { fields: { code: "required" } });
  }
  const result = await verifyMfa(await getDb(), token, code, env().authSecret);
  if (!result.ok) return errorJson(result.status, result.code, result.message);
  return Response.json({ staff: result.staff }, { headers: { "Set-Cookie": staffCookie(token, "signed_in") } });
}
