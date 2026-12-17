/**
 * Staff sign-in with a password and a required authenticator-app code (MFA).
 * Roles are read from the database on every request, never from the client.
 */
import { and, asc, eq, gt, isNull, ne } from "drizzle-orm";
import { audit } from "../audit";
import type { Db } from "../db";
import { staffSessions, staffUsers } from "../db/schema";
import type { StaffRole } from "../roles";
import {
  DUMMY_PASSWORD_HASH,
  decryptSecret,
  encryptSecret,
  hashPassword,
  newToken,
  newTotpSecret,
  otpauthUri,
  sha256,
  verifyPassword,
  verifyTotp,
} from "./crypto";

export const SESSION_HOURS = 12;
export const PENDING_MFA_MINUTES = 10;
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

export type StaffIdentity = { id: string; email: string; name: string; role: StaffRole };

type Failure = { ok: false; status: number; code: string; message: string };
const fail = (status: number, code: string, message: string): Failure => ({ ok: false, status, code, message });

const normaliseEmail = (email: string) => email.trim().toLowerCase();

export async function createStaff(
  db: Db,
  input: { email: string; name: string; role: StaffRole; password: string; temporary?: boolean },
  actor: { id: string; role: StaffRole } | null,
): Promise<StaffIdentity> {
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(staffUsers)
      .values({ email: normaliseEmail(input.email), name: input.name.trim(), role: input.role, passwordHash, passwordResetRequired: input.temporary ?? false })
      .returning({ id: staffUsers.id, email: staffUsers.email, name: staffUsers.name, role: staffUsers.role });
    await audit(tx, {
      actor,
      action: "staff.created",
      entityType: "staff_user",
      entityId: row.id,
      after: { email: row.email, role: row.role },
    });
    return row;
  });
}

export async function signIn(
  db: Db,
  input: { email: string; password: string; userAgent?: string | null },
  now = new Date(),
  options: { skipMfa?: boolean } = {},
): Promise<{ ok: true; token: string; next: "enrol_mfa" | "verify_mfa" | "signed_in" } | Failure> {
  const email = normaliseEmail(input.email);
  const [user] = await db.select().from(staffUsers).where(eq(staffUsers.email, email)).limit(1);

  if (!user) {
    await verifyPassword(input.password, DUMMY_PASSWORD_HASH);
    await audit(db, { action: "staff.sign_in_failed", reason: "unknown email" });
    return fail(401, "invalid_credentials", "That email and password do not match.");
  }
  if (user.disabledAt) {
    await audit(db, { action: "staff.sign_in_failed", entityType: "staff_user", entityId: user.id, reason: "disabled" });
    return fail(401, "invalid_credentials", "That email and password do not match.");
  }
  if (user.lockedUntil && user.lockedUntil > now) {
    return fail(423, "locked", "Too many attempts. Try again in a few minutes.");
  }

  if (!(await verifyPassword(input.password, user.passwordHash))) {
    const failures = user.failedLogins + 1;
    const lock = failures >= MAX_FAILED_LOGINS;
    await db
      .update(staffUsers)
      .set({
        failedLogins: lock ? 0 : failures,
        lockedUntil: lock ? new Date(now.getTime() + LOCK_MINUTES * 60_000) : user.lockedUntil,
      })
      .where(eq(staffUsers.id, user.id));
    await audit(db, {
      action: lock ? "staff.locked" : "staff.sign_in_failed",
      entityType: "staff_user",
      entityId: user.id,
      reason: "wrong password",
    });
    return lock
      ? fail(423, "locked", "Too many attempts. Try again in a few minutes.")
      : fail(401, "invalid_credentials", "That email and password do not match.");
  }

  const token = newToken();
  await db.transaction(async (tx) => {
    await tx.update(staffUsers).set({ failedLogins: 0, lockedUntil: null }).where(eq(staffUsers.id, user.id));
    await tx.insert(staffSessions).values({
      tokenHash: sha256(token),
      staffId: user.id,
      // Development with STAFF_MFA=off: the password alone signs in.
      mfaVerified: Boolean(options.skipMfa),
      expiresAt: new Date(now.getTime() + (options.skipMfa ? SESSION_HOURS * 3_600_000 : PENDING_MFA_MINUTES * 60_000)),
      userAgent: input.userAgent?.slice(0, 300) ?? null,
    });
    await audit(tx, { actor: user, action: options.skipMfa ? "staff.signed_in_without_mfa" : "staff.password_accepted", entityType: "staff_user", entityId: user.id });
  });
  return { ok: true, token, next: options.skipMfa ? "signed_in" : user.totpEnabledAt ? "verify_mfa" : "enrol_mfa" };
}

type SessionRow = typeof staffSessions.$inferSelect;
type UserRow = typeof staffUsers.$inferSelect;

export async function readSession(
  db: Db,
  token: string | null | undefined,
  now = new Date(),
): Promise<{ session: SessionRow; user: UserRow } | null> {
  if (!token) return null;
  const [row] = await db
    .select({ session: staffSessions, user: staffUsers })
    .from(staffSessions)
    .innerJoin(staffUsers, eq(staffSessions.staffId, staffUsers.id))
    .where(
      and(eq(staffSessions.tokenHash, sha256(token)), isNull(staffSessions.revokedAt), gt(staffSessions.expiresAt, now)),
    )
    .limit(1);
  if (!row || row.user.disabledAt) return null;
  return row;
}

/** Begin authenticator enrolment for a signed-in staff member who has none yet. */
export async function startMfaEnrolment(
  db: Db,
  token: string,
  authSecret: string,
  now = new Date(),
): Promise<{ ok: true; secret: string; otpauthUri: string } | Failure> {
  const current = await readSession(db, token, now);
  if (!current) return fail(401, "session_expired", "Sign in again.");
  if (current.user.totpEnabledAt) return fail(409, "already_enrolled", "An authenticator is already set up.");
  // Offer the same key until setup is finished, so reopening this step does not
  // break an authenticator the person has already added. A reset clears it.
  if (current.user.totpSecretEnc) {
    const secret = decryptSecret(current.user.totpSecretEnc, authSecret);
    return { ok: true, secret, otpauthUri: otpauthUri(secret, current.user.email) };
  }
  const secret = newTotpSecret();
  await db
    .update(staffUsers)
    .set({ totpSecretEnc: encryptSecret(secret, authSecret), totpLastStep: null })
    .where(eq(staffUsers.id, current.user.id));
  return { ok: true, secret, otpauthUri: otpauthUri(secret, current.user.email) };
}

/** Check an authenticator code. Completes enrolment if needed and upgrades the session. */
export async function verifyMfa(
  db: Db,
  token: string,
  code: string,
  authSecret: string,
  now = new Date(),
): Promise<{ ok: true; staff: StaffIdentity } | Failure> {
  const current = await readSession(db, token, now);
  if (!current) return fail(401, "session_expired", "Sign in again.");
  const { user, session } = current;
  if (!user.totpSecretEnc) return fail(409, "enrolment_required", "Set up an authenticator first.");

  const step = verifyTotp(decryptSecret(user.totpSecretEnc, authSecret), code.trim(), now.getTime(), user.totpLastStep);
  if (step == null) {
    await audit(db, { actor: user, action: "staff.mfa_failed", entityType: "staff_user", entityId: user.id });
    return fail(401, "invalid_code", "That code did not match. Check the time on your phone and try the newest code.");
  }

  const enrolling = !user.totpEnabledAt;
  await db.transaction(async (tx) => {
    await tx
      .update(staffUsers)
      .set({ totpLastStep: step, totpEnabledAt: user.totpEnabledAt ?? now })
      .where(eq(staffUsers.id, user.id));
    await tx
      .update(staffSessions)
      .set({ mfaVerified: true, expiresAt: new Date(now.getTime() + SESSION_HOURS * 3_600_000) })
      .where(eq(staffSessions.tokenHash, session.tokenHash));
    await audit(tx, {
      actor: user,
      action: enrolling ? "staff.mfa_enrolled" : "staff.signed_in",
      entityType: "staff_user",
      entityId: user.id,
    });
  });
  return { ok: true, staff: { id: user.id, email: user.email, name: user.name, role: user.role } };
}

export async function signOut(db: Db, token: string, now = new Date()): Promise<void> {
  const current = await readSession(db, token, now);
  if (!current) return;
  await db.update(staffSessions).set({ revokedAt: now }).where(eq(staffSessions.tokenHash, current.session.tokenHash));
  await audit(db, { actor: current.user, action: "staff.signed_out", entityType: "staff_user", entityId: current.user.id });
}

/** A fully signed-in staff member (password and MFA) with one of the allowed roles. */
export async function authorise(
  db: Db,
  token: string | null | undefined,
  allowed: readonly StaffRole[],
  now = new Date(),
): Promise<{ ok: true; staff: StaffIdentity } | Failure> {
  const current = await readSession(db, token, now);
  if (!current) return fail(401, "unauthorized", "Sign in to the staff app.");
  if (!current.session.mfaVerified) return fail(401, "mfa_required", "Enter your authenticator code to finish signing in.");
  const { user } = current;
  if (user.passwordResetRequired) return fail(403, "password_change_required", "Choose a new password to finish setting up your account.");
  if (!allowed.includes(user.role)) {
    return fail(403, "forbidden", "Your role does not include this action.");
  }
  return { ok: true, staff: { id: user.id, email: user.email, name: user.name, role: user.role } };
}

/**
 * Change your own password. Needs a session that has passed MFA. Clears the
 * temporary-password flag and signs out every other session.
 */
export async function changePassword(
  db: Db,
  token: string | null | undefined,
  input: { currentPassword: string; newPassword: string },
  now = new Date(),
): Promise<{ ok: true } | Failure> {
  const current = await readSession(db, token, now);
  if (!current || !current.session.mfaVerified) return fail(401, "unauthorized", "Sign in to the staff app.");
  if (!(await verifyPassword(input.currentPassword, current.user.passwordHash))) {
    await audit(db, { actor: current.user, action: "staff.password_change_failed", entityType: "staff_user", entityId: current.user.id });
    return fail(401, "invalid_credentials", "Your current password is not right.");
  }
  if (input.newPassword.length < 12) return fail(400, "weak_password", "Use at least 12 characters.");
  if (input.newPassword === input.currentPassword) return fail(400, "weak_password", "Choose a password you have not used here.");
  const passwordHash = await hashPassword(input.newPassword);
  await db.transaction(async (tx) => {
    await tx.update(staffUsers).set({ passwordHash, passwordResetRequired: false }).where(eq(staffUsers.id, current.user.id));
    await tx
      .update(staffSessions)
      .set({ revokedAt: now })
      .where(and(eq(staffSessions.staffId, current.user.id), isNull(staffSessions.revokedAt), ne(staffSessions.tokenHash, current.session.tokenHash)));
    await audit(tx, { actor: current.user, action: "staff.password_changed", entityType: "staff_user", entityId: current.user.id });
  });
  return { ok: true };
}

// ---------------------------------------------------------------- team (owner)

export async function listStaff(db: Db) {
  const rows = await db.select().from(staffUsers).orderBy(asc(staffUsers.name));
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    mfaEnabled: row.totpEnabledAt != null,
    passwordResetRequired: row.passwordResetRequired,
    disabled: row.disabledAt != null,
    locked: row.lockedUntil != null && row.lockedUntil > new Date(),
    createdAt: row.createdAt.toISOString(),
  }));
}

async function activeOwners(db: Db) {
  return db.select({ id: staffUsers.id }).from(staffUsers).where(and(eq(staffUsers.role, "owner"), isNull(staffUsers.disabledAt)));
}

/** Owner changes a team member: role, disable/enable, or a fresh temporary password and authenticator. */
export async function updateStaff(
  db: Db,
  actor: StaffIdentity,
  staffId: string,
  change: { role?: StaffRole; disabled?: boolean; resetAccess?: boolean },
  now = new Date(),
): Promise<{ ok: true; temporaryPassword?: string } | Failure> {
  const [user] = await db.select().from(staffUsers).where(eq(staffUsers.id, staffId)).limit(1);
  if (!user) return fail(404, "not_found", "No such team member.");
  const losingOwner = user.role === "owner" && ((change.role && change.role !== "owner") || change.disabled === true);
  if (losingOwner && (await activeOwners(db)).filter((row) => row.id !== user.id).length === 0) {
    return fail(409, "last_owner", "Keep at least one active owner.");
  }
  if (user.id === actor.id && (change.disabled || (change.role && change.role !== user.role))) {
    return fail(409, "self_change", "Ask another owner to change your own role or access.");
  }
  let temporaryPassword: string | undefined;
  const next: Partial<typeof staffUsers.$inferInsert> = {};
  if (change.role) next.role = change.role;
  if (change.disabled !== undefined) next.disabledAt = change.disabled ? now : null;
  if (change.resetAccess) {
    temporaryPassword = newToken().slice(0, 16);
    next.passwordHash = await hashPassword(temporaryPassword);
    next.passwordResetRequired = true;
    next.totpSecretEnc = null;
    next.totpEnabledAt = null;
    next.totpLastStep = null;
    next.failedLogins = 0;
    next.lockedUntil = null;
  }
  if (Object.keys(next).length === 0) return fail(400, "invalid_fields", "Nothing to change.");
  await db.transaction(async (tx) => {
    await tx.update(staffUsers).set(next).where(eq(staffUsers.id, user.id));
    if (change.disabled || change.resetAccess || change.role) {
      await tx.update(staffSessions).set({ revokedAt: now }).where(and(eq(staffSessions.staffId, user.id), isNull(staffSessions.revokedAt)));
    }
    await audit(tx, {
      actor,
      action: "staff.updated",
      entityType: "staff_user",
      entityId: user.id,
      before: { role: user.role, disabled: user.disabledAt != null },
      after: { role: change.role ?? user.role, disabled: change.disabled ?? user.disabledAt != null, accessReset: change.resetAccess ?? false },
    });
  });
  return { ok: true, temporaryPassword };
}
