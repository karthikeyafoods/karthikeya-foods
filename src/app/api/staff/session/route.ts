import { connection } from "next/server";
import { clearStaffCookie, isSameOrigin, readStaffToken, staffCookie } from "@/lib/auth/request";
import { authorise, signIn, signOut } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { errorJson, readJson } from "@/lib/http";
import { STAFF_ROLES } from "@/lib/roles";

/** Who is signed in. */
export async function GET(request: Request) {
  await connection();
  const db = await getDb();
  const result = await authorise(db, readStaffToken(request), STAFF_ROLES);
  if (!result.ok) return errorJson(result.status, result.code, result.message);
  return Response.json({ staff: result.staff });
}

/** Step 1: email and password. Step 2 is /api/staff/mfa/verify. */
export async function POST(request: Request) {
  await connection();
  if (!isSameOrigin(request)) return errorJson(403, "cross_site", "This request came from another site.");
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = body.value as { email?: unknown; password?: unknown };
  if (typeof value.email !== "string" || typeof value.password !== "string" || !value.email || !value.password) {
    return errorJson(400, "invalid_fields", "Enter your email and password.", {
      fields: { email: !value.email ? "required" : undefined, password: !value.password ? "required" : undefined },
    });
  }
  const db = await getDb();
  const result = await signIn(db, {
    email: value.email,
    password: value.password,
    userAgent: request.headers.get("user-agent"),
  }, new Date(), { skipMfa: env().skipStaffMfa });
  if (!result.ok) return errorJson(result.status, result.code, result.message);
  return Response.json(
    { next: result.next },
    { status: 200, headers: { "Set-Cookie": staffCookie(result.token, result.next === "signed_in" ? "signed_in" : "pending_mfa") } },
  );
}

export async function DELETE(request: Request) {
  await connection();
  if (!isSameOrigin(request)) return errorJson(403, "cross_site", "This request came from another site.");
  const token = readStaffToken(request);
  if (token) await signOut(await getDb(), token);
  return new Response(null, { status: 204, headers: { "Set-Cookie": clearStaffCookie() } });
}
