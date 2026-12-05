import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { base32Decode, hotp, totpStep } from "@/lib/auth/crypto";
import { isSameOrigin } from "@/lib/auth/request";
import {
  MAX_FAILED_LOGINS,
  authorise,
  createStaff,
  signIn,
  signOut,
  startMfaEnrolment,
  verifyMfa,
} from "@/lib/auth/staff";
import { auditEvents } from "@/lib/db/schema";
import { parseEnv } from "@/lib/env";
import { STAFF_ROLES, rolesFor } from "@/lib/roles";
import { freshDb } from "./helpers";

const SECRET = "test-auth-secret-that-is-long-enough-for-aes";
const PASSWORD = "a-long-test-password";
let handle: Awaited<ReturnType<typeof freshDb>>;

beforeAll(async () => {
  handle = await freshDb();
  await createStaff(handle.db, { email: "Owner@Example.test", name: "Owner", role: "owner", password: PASSWORD }, null);
  await createStaff(handle.db, { email: "pack@example.test", name: "Packer", role: "fulfilment", password: PASSWORD }, null);
  await createStaff(handle.db, { email: "lock@example.test", name: "Lock", role: "finance", password: PASSWORD }, null);
});
afterAll(() => handle.close());

/** Password, enrol an authenticator, confirm a code. Returns a signed-in token. */
async function enrolAndSignIn(email: string, now: Date) {
  const first = await signIn(handle.db, { email, password: PASSWORD }, now);
  if (!first.ok) throw new Error(first.message);
  expect(first.next).toBe("enrol_mfa");
  const enrol = await startMfaEnrolment(handle.db, first.token, SECRET, now);
  if (!enrol.ok) throw new Error(enrol.message);
  const code = hotp(base32Decode(enrol.secret), totpStep(now.getTime()));
  const verified = await verifyMfa(handle.db, first.token, code, SECRET, now);
  expect(verified.ok).toBe(true);
  return { token: first.token, secret: enrol.secret };
}

describe("staff sign-in with MFA", () => {
  it("requires an authenticator code before any staff action", async () => {
    const now = new Date("2026-12-05T06:00:00Z");
    const pending = await signIn(handle.db, { email: "owner@example.test", password: PASSWORD }, now);
    if (!pending.ok) throw new Error(pending.message);
    const denied = await authorise(handle.db, pending.token, rolesFor("refunds.approve"), now);
    expect(denied).toMatchObject({ ok: false, status: 401, code: "mfa_required" });
  });

  it("enrols, signs in, and enforces roles on the server", async () => {
    const now = new Date("2026-12-05T06:05:00Z");
    const owner = await enrolAndSignIn("owner@example.test", now);
    const packer = await enrolAndSignIn("pack@example.test", now);

    expect(await authorise(handle.db, owner.token, rolesFor("refunds.approve"), now)).toMatchObject({
      ok: true,
      staff: { role: "owner", email: "owner@example.test" },
    });
    expect(await authorise(handle.db, packer.token, rolesFor("orders.view"), now)).toMatchObject({ ok: true });
    expect(await authorise(handle.db, packer.token, rolesFor("refunds.approve"), now)).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(await authorise(handle.db, packer.token, rolesFor("catalogue.view_private_prices"), now)).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(await authorise(handle.db, "forged-token", rolesFor("orders.view"), now)).toMatchObject({
      ok: false,
      status: 401,
    });

    // Second sign-in asks for a code (already enrolled) and refuses the code just used.
    const later = new Date(now.getTime() + 5_000);
    const again = await signIn(handle.db, { email: "owner@example.test", password: PASSWORD }, later);
    if (!again.ok) throw new Error(again.message);
    expect(again.next).toBe("verify_mfa");
    const reused = hotp(base32Decode(owner.secret), totpStep(now.getTime()));
    expect(await verifyMfa(handle.db, again.token, reused, SECRET, later)).toMatchObject({ ok: false, code: "invalid_code" });
    const fresh = new Date(now.getTime() + 60_000);
    const nextCode = hotp(base32Decode(owner.secret), totpStep(fresh.getTime()));
    expect(await verifyMfa(handle.db, again.token, nextCode, SECRET, fresh)).toMatchObject({ ok: true });

    // Sign-out revokes the session.
    await signOut(handle.db, owner.token, fresh);
    expect(await authorise(handle.db, owner.token, rolesFor("orders.view"), fresh)).toMatchObject({ ok: false, status: 401 });
  });

  it("expires sessions", async () => {
    const now = new Date("2026-12-05T07:00:00Z");
    const packer = await signIn(handle.db, { email: "pack@example.test", password: PASSWORD }, now);
    if (!packer.ok) throw new Error(packer.message);
    const muchLater = new Date(now.getTime() + 13 * 3_600_000);
    expect(await authorise(handle.db, packer.token, rolesFor("orders.view"), muchLater)).toMatchObject({ ok: false, status: 401 });
  });

  it("does not reveal whether an email exists", async () => {
    const unknown = await signIn(handle.db, { email: "nobody@example.test", password: PASSWORD });
    const wrong = await signIn(handle.db, { email: "pack@example.test", password: "not-the-password" });
    expect(unknown).toMatchObject({ ok: false, status: 401, code: "invalid_credentials" });
    expect(wrong).toMatchObject({ ok: false, status: 401, code: "invalid_credentials" });
  });

  it("locks the account after repeated wrong passwords", async () => {
    const now = new Date("2026-12-05T08:00:00Z");
    let last;
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
      last = await signIn(handle.db, { email: "lock@example.test", password: "wrong-password-here" }, now);
    }
    expect(last).toMatchObject({ ok: false, status: 423 });
    expect(await signIn(handle.db, { email: "lock@example.test", password: PASSWORD }, now)).toMatchObject({ status: 423 });
    const after = new Date(now.getTime() + 16 * 60_000);
    expect(await signIn(handle.db, { email: "lock@example.test", password: PASSWORD }, after)).toMatchObject({ ok: true });
  });

  it("writes an audit trail", async () => {
    const actions = (await handle.db.select({ action: auditEvents.action }).from(auditEvents)).map((row) => row.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "staff.created",
        "staff.password_accepted",
        "staff.mfa_enrolled",
        "staff.signed_in",
        "staff.signed_out",
        "staff.sign_in_failed",
        "staff.locked",
      ]),
    );
    const failed = await handle.db.select().from(auditEvents).where(eq(auditEvents.action, "staff.mfa_failed"));
    expect(failed.length).toBeGreaterThan(0);
  });
});

describe("cross-site protection", () => {
  const post = (origin: string | null) =>
    new Request("http://shop.test/api/staff/session", {
      method: "POST",
      headers: { host: "shop.test", ...(origin ? { origin } : {}) },
    });

  it("allows same-origin writes and refuses other sites", () => {
    expect(isSameOrigin(post("http://shop.test"))).toBe(true);
    expect(isSameOrigin(post(null))).toBe(true);
    expect(isSameOrigin(post("https://evil.test"))).toBe(false);
  });
});

describe("development without an authenticator", () => {
  it("signs in with the password alone when asked, and is refused outside development", async () => {
    await createStaff(handle.db, { email: "nomfa@example.test", name: "No MFA", role: "owner", password: PASSWORD }, null);
    const now = new Date("2026-12-05T10:00:00Z");
    const result = await signIn(handle.db, { email: "nomfa@example.test", password: PASSWORD }, now, { skipMfa: true });
    expect(result).toMatchObject({ ok: true, next: "signed_in" });
    if (!result.ok) return;
    expect(await authorise(handle.db, result.token, STAFF_ROLES, now)).toMatchObject({ ok: true });

    const base = { DATABASE_URL: "postgres://db/x", AUTH_SECRET: "x".repeat(48), SITE_URL: "https://staging.example.test", CRON_SECRET: "c".repeat(32) };
    expect(parseEnv({ APP_ENV: "development", STAFF_MFA: "off" }).skipStaffMfa).toBe(true);
    expect(parseEnv({ APP_ENV: "development" }).skipStaffMfa).toBe(false);
    expect(() => parseEnv({ ...base, APP_ENV: "staging", STAFF_MFA: "off" })).toThrow(/development only/);
    expect(() => parseEnv({ ...base, APP_ENV: "production", STAFF_MFA: "off" })).toThrow(/development only/);
  });
});

describe("authenticator set-up", () => {
  it("shows the same key when the set-up step is reopened, so an app already added keeps working", async () => {
    const now = new Date("2026-12-05T06:00:00Z");
    await createStaff(handle.db, { email: "reopen@example.test", name: "Reopen", role: "marketing", password: PASSWORD }, null);
    const first = await signIn(handle.db, { email: "reopen@example.test", password: PASSWORD }, now);
    if (!first.ok) throw new Error(first.message);
    const opened = await startMfaEnrolment(handle.db, first.token, SECRET, now);
    // The page is reloaded, or the person signs in again before finishing.
    const again = await signIn(handle.db, { email: "reopen@example.test", password: PASSWORD }, now);
    if (!opened.ok || !again.ok) throw new Error("set-up failed");
    const reopened = await startMfaEnrolment(handle.db, again.token, SECRET, now);
    expect(reopened.ok && reopened.secret).toBe(opened.secret);
    const code = hotp(base32Decode(opened.secret), totpStep(now.getTime()));
    expect((await verifyMfa(handle.db, again.token, code, SECRET, now)).ok).toBe(true);
  });
});
