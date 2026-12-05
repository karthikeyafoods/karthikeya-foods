import { connection } from "next/server";
import { isSameOrigin, readStaffToken } from "@/lib/auth/request";
import { startMfaEnrolment } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { errorJson } from "@/lib/http";

/** Returns the secret to add to an authenticator app. Confirm with /api/staff/mfa/verify. */
export async function POST(request: Request) {
  await connection();
  if (!isSameOrigin(request)) return errorJson(403, "cross_site", "This request came from another site.");
  const token = readStaffToken(request);
  if (!token) return errorJson(401, "session_expired", "Sign in again.");
  const result = await startMfaEnrolment(await getDb(), token, env().authSecret);
  if (!result.ok) return errorJson(result.status, result.code, result.message);
  return Response.json(
    { secret: result.secret, otpauthUri: result.otpauthUri },
    { headers: { "Cache-Control": "no-store" } },
  );
}
