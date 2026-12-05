/** Route-handler glue: staff cookie, same-origin check, and permission gate. */
import { connection } from "next/server";
import { getDb, type Db } from "../db";
import { env } from "../env";
import { errorJson } from "../http";
import { rolesFor, type Permission } from "../roles";
import { authorise, PENDING_MFA_MINUTES, SESSION_HOURS, type StaffIdentity } from "./staff";

export function staffCookieName(): string {
  return env().secureCookies ? "__Host-kf_staff" : "kf_staff";
}

export function readStaffToken(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  const name = staffCookieName();
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function staffCookie(token: string, stage: "pending_mfa" | "signed_in"): string {
  const maxAge = stage === "signed_in" ? SESSION_HOURS * 3600 : PENDING_MFA_MINUTES * 60;
  const parts = [`${staffCookieName()}=${encodeURIComponent(token)}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${maxAge}`];
  if (env().secureCookies) parts.push("Secure");
  return parts.join("; ");
}

export function clearStaffCookie(): string {
  const parts = [`${staffCookieName()}=`, "Path=/", "HttpOnly", "SameSite=Strict", "Max-Age=0"];
  if (env().secureCookies) parts.push("Secure");
  return parts.join("; ");
}

/**
 * Refuse cross-site writes. Browsers send Origin on POST/PUT/PATCH/DELETE;
 * it must match the host this request was addressed to.
 */
export function isSameOrigin(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD") return true;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export type StaffContext = { ok: true; staff: StaffIdentity; db: Db } | { ok: false; response: Response };

export async function requireStaff(request: Request, permission: Permission): Promise<StaffContext> {
  await connection();
  if (!isSameOrigin(request)) {
    return { ok: false, response: errorJson(403, "cross_site", "This request came from another site.") };
  }
  const db = await getDb();
  const result = await authorise(db, readStaffToken(request), rolesFor(permission));
  if (!result.ok) return { ok: false, response: errorJson(result.status, result.code, result.message) };
  return { ok: true, staff: result.staff, db };
}
