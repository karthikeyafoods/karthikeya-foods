/**
 * Staff sign-in with a password and a required authenticator-app code (MFA).
 * Roles are read from the database on every request, never from the client.
 */
import { and, asc, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import { audit } from "../audit";
import type { Db } from "../db";
import { billingCounters, locations, rolePermissions, roles, staffLocations, staffSessions, staffUsers } from "../db/schema";
import {
  ALL_PERMISSIONS,
  can,
  isPermission,
  isSuperAdmin,
  LEGACY_ROLE_KEY,
  legacyRoleFor,
  STAFF_ROLES,
  SUPER_ADMIN,
  ADMIN,
  type LocationScope,
  type Permission,
  type RoleKey,
  type StaffRole,
} from "../roles";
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

/**
 * A signed-in staff member as the server sees them: their role, the
 * permissions that role has right now, and the locations they may use.
 */
export type StaffIdentity = {
  id: string;
  email: string;
  name: string;
  /** Legacy role, null for roles added in this release. Use `roleKey` and `permissions`. */
  role: StaffRole | null;
  roleKey: RoleKey;
  roleName: string;
  permissions: Permission[];
  locationScope: LocationScope;
  /** Locations assigned to this person. With scope "all" they may use every location. */
  locationIds: string[];
  counterId?: string | null;
};

type Failure = { ok: false; status: number; code: string; message: string };
const fail = (status: number, code: string, message: string): Failure => ({ ok: false, status, code, message });

const normaliseEmail = (email: string) => email.trim().toLowerCase();

/** A role key, or a legacy role name, to the role key. */
export function resolveRoleKey(value: unknown): RoleKey | null {
  if (typeof value !== "string" || !value) return null;
  return (STAFF_ROLES as readonly string[]).includes(value) ? LEGACY_ROLE_KEY[value as StaffRole] : value;
}

type Exec = Pick<Db, "select">;

/** Load what a staff member may do, from the database. */
export async function staffIdentity(db: Exec, user: Pick<typeof staffUsers.$inferSelect, "id" | "email" | "name" | "role" | "roleKey" | "counterId">): Promise<StaffIdentity> {
  const roleKey = user.roleKey ?? (user.role ? LEGACY_ROLE_KEY[user.role] : "auditor");
  const [role] = await db.select().from(roles).where(eq(roles.key, roleKey));
  const granted = roleKey === SUPER_ADMIN ? ALL_PERMISSIONS : (await db.select({ permission: rolePermissions.permission }).from(rolePermissions).where(eq(rolePermissions.roleKey, roleKey))).map((row) => row.permission).filter(isPermission);
  const assigned = await db
    .select({ id: staffLocations.locationId })
    .from(staffLocations)
    .innerJoin(locations, eq(locations.id, staffLocations.locationId))
    .where(and(eq(staffLocations.staffId, user.id), eq(locations.active, true)));
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    roleKey,
    roleName: role?.name ?? roleKey,
    // An archived role keeps nothing.
    // These central tools have no per-store view. Local staff use Stock by location and POS settlement.
    permissions: role && !role.archivedAt ? granted.filter((key) => role.locationScope !== "assigned" ||
      !["reports.aggregate", "reports.full", "finance.manage", "inventory.manage", "fulfilment.dispatch", "orders.cancel", "refunds.approve"].includes(key)) : [],
    locationScope: role?.locationScope === "assigned" ? "assigned" : "all",
    counterId: user.counterId,
    locationIds: assigned.map((row) => row.id),
  };
}

export async function validCounter(db: Db, id: unknown, locations: string[]) {
  if (typeof id !== "string" || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return false;
  const [row] = await db.select().from(billingCounters).where(eq(billingCounters.id, id));
  return !!row?.active && locations.includes(row.locationId);
}

export async function createStaff(
  db: Db,
  input: { email: string; name: string; role: StaffRole | RoleKey; password: string; temporary?: boolean; phone?: string | null; counterId?: string | null; locationIds?: string[] },
  actor: StaffIdentity | { id: string; role: StaffRole } | null,
): Promise<StaffIdentity> {
  const roleKey = resolveRoleKey(input.role)!;
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(staffUsers)
      .values({ email: normaliseEmail(input.email), name: input.name.trim(), role: legacyRoleFor(roleKey), roleKey, counterId: input.counterId, phone: input.phone ?? null, passwordHash, passwordResetRequired: input.temporary ?? false })
      .returning();
    for (const locationId of input.locationIds ?? []) {
      await tx.insert(staffLocations).values({ staffId: row.id, locationId, assignedBy: actor?.id ?? null });
    }
    await audit(tx, {
      actor,
      action: "staff.created",
      entityType: "staff_user",
      entityId: row.id,
      after: { email: row.email, roleKey, counterId: input.counterId, locationIds: input.locationIds ?? [] },
    });
    return staffIdentity(tx, row);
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
  return { ok: true, staff: await staffIdentity(db, user) };
}

export async function signOut(db: Db, token: string, now = new Date()): Promise<void> {
  const current = await readSession(db, token, now);
  if (!current) return;
  await db.update(staffSessions).set({ revokedAt: now }).where(eq(staffSessions.tokenHash, current.session.tokenHash));
  await audit(db, { actor: current.user, action: "staff.signed_out", entityType: "staff_user", entityId: current.user.id });
}

/**
 * A fully signed-in staff member (password and MFA) allowed to do this:
 * - a permission: their role must have it now (read from the database);
 * - "any": any signed-in staff member;
 * - a list of legacy roles (older callers and tests).
 */
export async function authorise(
  db: Db,
  token: string | null | undefined,
  allowed: Permission | "any" | readonly StaffRole[],
  now = new Date(),
): Promise<{ ok: true; staff: StaffIdentity } | Failure> {
  const current = await readSession(db, token, now);
  if (!current) return fail(401, "unauthorized", "Sign in to the staff app.");
  if (!current.session.mfaVerified) return fail(401, "mfa_required", "Enter your authenticator code to finish signing in.");
  const { user } = current;
  if (user.passwordResetRequired) return fail(403, "password_change_required", "Choose a new password to finish setting up your account.");
  const staff = await staffIdentity(db, user);
  const permitted =
    allowed === "any" ? true : typeof allowed === "string" ? can(staff, allowed) : (STAFF_ROLES as readonly string[]).every((role) => allowed.includes(role as StaffRole)) || (user.role != null && allowed.includes(user.role));
  if (!permitted) return fail(403, "forbidden", "Your role does not include this action.");
  return { ok: true, staff };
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
  const assigned = await db.select().from(staffLocations);
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    roleKey: row.roleKey ?? (row.role ? LEGACY_ROLE_KEY[row.role] : null),
    phone: row.phone,
    counterId: row.counterId,
    locationIds: assigned.filter((item) => item.staffId === row.id).map((item) => item.locationId),
    mfaEnabled: row.totpEnabledAt != null,
    passwordResetRequired: row.passwordResetRequired,
    disabled: row.disabledAt != null,
    locked: row.lockedUntil != null && row.lockedUntil > new Date(),
    createdAt: row.createdAt.toISOString(),
  }));
}

async function activeOwners(db: Db) {
  return db.select({ id: staffUsers.id }).from(staffUsers).where(and(eq(staffUsers.roleKey, SUPER_ADMIN), isNull(staffUsers.disabledAt)));
}

/**
 * May `actor` give `roleKey` to someone (who now holds `currentKey`)?
 * Only a Super Admin grants or removes Super Admin or Admin. Nobody else
 * may hand out a role with a permission they lack themselves.
 */
export async function checkRoleGrant(db: Exec, actor: StaffIdentity, roleKey: RoleKey, currentKey: RoleKey | null): Promise<Failure | null> {
  const [role] = await db.select().from(roles).where(eq(roles.key, roleKey));
  if (!role || role.archivedAt) return fail(400, "unknown_role", "Choose one of the current roles.");
  if (isSuperAdmin(actor)) return null;
  if ([roleKey, currentKey].some((key) => key === SUPER_ADMIN || key === ADMIN)) {
    return fail(403, "super_admin_required", "Only a Super Admin grants or removes Super Admin or Admin access.");
  }
  const granted = (await db.select({ permission: rolePermissions.permission }).from(rolePermissions).where(eq(rolePermissions.roleKey, roleKey))).map((row) => row.permission);
  const beyond = granted.filter((permission) => !actor.permissions.includes(permission as Permission));
  if (beyond.length) return fail(403, "permission_escalation", `That role can do things you cannot (${beyond.join(", ")}). Ask a Super Admin.`);
  return null;
}

/** Changes a team member: role, assigned locations, disable/enable, or a fresh temporary password and authenticator. */
export async function updateStaff(
  db: Db,
  actor: StaffIdentity,
  staffId: string,
  change: { role?: StaffRole | RoleKey; disabled?: boolean; resetAccess?: boolean; counterId?: string | null; locationIds?: string[]; phone?: string | null },
  now = new Date(),
): Promise<{ ok: true; temporaryPassword?: string } | Failure> {
  const [user] = await db.select().from(staffUsers).where(eq(staffUsers.id, staffId)).limit(1);
  if (!user) return fail(404, "not_found", "No such team member.");
  const currentKey = user.roleKey ?? (user.role ? LEGACY_ROLE_KEY[user.role] : null);
  const nextKey = change.role !== undefined ? resolveRoleKey(change.role) : null;
  if (change.role !== undefined && !nextKey) return fail(400, "unknown_role", "Choose one of the current roles.");
  const roleChanges = nextKey != null && nextKey !== currentKey;
  if (user.id === actor.id && (change.disabled || roleChanges)) {
    return fail(409, "self_change", "Ask another Super Admin to change your own role or access.");
  }
  // Admins may not manage Super Admins or other Admins at all.
  if (!isSuperAdmin(actor) && (currentKey === SUPER_ADMIN || currentKey === ADMIN) && user.id !== actor.id) {
    return fail(403, "super_admin_required", "Only a Super Admin changes a Super Admin's or Admin's access.");
  }
  if (roleChanges) {
    const refused = await checkRoleGrant(db, actor, nextKey, currentKey);
    if (refused) return refused;
  }
  const losingOwner = currentKey === SUPER_ADMIN && (roleChanges || change.disabled === true);
  if (losingOwner && (await activeOwners(db)).filter((row) => row.id !== user.id).length === 0) {
    return fail(409, "last_owner", "Keep at least one active Super Admin (owner).");
  }
  if (change.locationIds) {
    const found = change.locationIds.length ? await db.select({ id: locations.id }).from(locations).where(inArray(locations.id, change.locationIds)) : [];
    if (found.length !== new Set(change.locationIds).size) return fail(400, "unknown_location", "One of those locations does not exist.");
  }
  let temporaryPassword: string | undefined;
  const next: Partial<typeof staffUsers.$inferInsert> = {};
  if (roleChanges) {
    next.roleKey = nextKey;
    next.role = legacyRoleFor(nextKey);
  }
  if (change.counterId !== undefined) {
    if (change.counterId !== null && !await validCounter(db, change.counterId, change.locationIds ?? []))
      return fail(400, "invalid_fields", "Choose a counter in one of the selected stores.");
    next.counterId = change.counterId;
  }
  if (change.phone !== undefined) next.phone = change.phone;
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
  if (Object.keys(next).length === 0 && !change.locationIds) return fail(400, "invalid_fields", "Nothing to change.");
  const beforeLocations = (await db.select({ id: staffLocations.locationId }).from(staffLocations).where(eq(staffLocations.staffId, user.id))).map((row) => row.id);
  await db.transaction(async (tx) => {
    if (Object.keys(next).length) await tx.update(staffUsers).set(next).where(eq(staffUsers.id, user.id));
    if (change.locationIds) {
      await tx.delete(staffLocations).where(eq(staffLocations.staffId, user.id));
      for (const locationId of new Set(change.locationIds)) await tx.insert(staffLocations).values({ staffId: user.id, locationId, assignedBy: actor.id, assignedAt: now });
    }
    if (change.disabled || change.resetAccess || roleChanges) {
      await tx.update(staffSessions).set({ revokedAt: now }).where(and(eq(staffSessions.staffId, user.id), isNull(staffSessions.revokedAt)));
    }
    await audit(tx, {
      actor,
      action: "staff.updated",
      entityType: "staff_user",
      entityId: user.id,
      before: { counterId: user.counterId, roleKey: currentKey, disabled: user.disabledAt != null, locationIds: beforeLocations },
      after: { counterId: change.counterId === undefined ? user.counterId : change.counterId, roleKey: roleChanges ? nextKey : currentKey, disabled: change.disabled ?? user.disabledAt != null, accessReset: change.resetAccess ?? false, locationIds: change.locationIds ?? beforeLocations },
    });
  });
  return { ok: true, temporaryPassword };
}
