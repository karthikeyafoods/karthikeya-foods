/**
 * Roles and the permission matrix (Staff → Roles and permissions).
 *
 * The rules that keep ownership safe are checked here on the server:
 * - The Super Admin role always has every permission and cannot be edited.
 * - Only a Super Admin edits the Admin role.
 * - Nobody but a Super Admin edits the role they hold themselves.
 * - Nobody grants a permission they do not have themselves.
 * Every change is audited with the permissions before and after.
 */
import { and, asc, eq, isNull } from "drizzle-orm";
import { audit } from "../audit";
import type { StaffIdentity } from "../auth/staff";
import { rolePermissions, roles, staffUsers } from "../db/schema";
import { ADMIN, ALL_PERMISSIONS, DEFAULT_ROLES, isPermission, isSuperAdmin, PERMISSION_CATALOGUE, SUPER_ADMIN, type Permission } from "../roles";
import { fail, isUniqueViolation, type Exec, type Failure } from "./common";

export type RoleView = {
  key: string;
  name: string;
  description: string;
  locationScope: "all" | "assigned";
  isDefault: boolean;
  archived: boolean;
  /** Super Admin: always everything. */
  permissions: Permission[];
  members: number;
  /** Whether the person asking may change this role. */
  editable: boolean;
};

/** Every role with its permissions, plus the permission catalogue for the matrix. */
export async function listRoles(db: Exec, viewer: StaffIdentity) {
  const rows = await db.select().from(roles).orderBy(asc(roles.createdAt), asc(roles.key));
  const grants = await db.select().from(rolePermissions);
  const staff = await db.select({ roleKey: staffUsers.roleKey }).from(staffUsers).where(isNull(staffUsers.disabledAt));
  const order = (key: string) => {
    const index = DEFAULT_ROLES.findIndex((role) => role.key === key);
    return index === -1 ? DEFAULT_ROLES.length : index;
  };
  rows.sort((a, b) => order(a.key) - order(b.key) || a.name.localeCompare(b.name));
  const view: RoleView[] = rows.map((row) => ({
    key: row.key,
    name: row.name,
    description: row.description,
    locationScope: row.locationScope === "assigned" ? "assigned" : "all",
    isDefault: row.isDefault,
    archived: row.archivedAt != null,
    permissions: row.key === SUPER_ADMIN ? ALL_PERMISSIONS : grants.filter((grant) => grant.roleKey === row.key).map((grant) => grant.permission).filter(isPermission),
    members: staff.filter((member) => member.roleKey === row.key).length,
    editable: editRefusal(viewer, row.key) === null,
  }));
  const catalogue = Object.entries(PERMISSION_CATALOGUE).map(([key, value]) => ({ key, ...value }));
  return { roles: view, permissions: catalogue };
}

function editRefusal(actor: StaffIdentity, roleKey: string): Failure | null {
  if (roleKey === SUPER_ADMIN) return fail(403, "protected_role", "The Super Admin role always has every permission and cannot be changed.");
  if (isSuperAdmin(actor)) return null;
  if (roleKey === ADMIN) return fail(403, "super_admin_required", "Only a Super Admin changes the Admin role.");
  if (actor.roleKey === roleKey) return fail(403, "self_change", "Ask a Super Admin to change the role you hold.");
  return null;
}

function cleanPermissions(value: unknown): Permission[] | Failure {
  if (!Array.isArray(value)) return fail(400, "invalid_fields", "Permissions must be a list.");
  const unknown = value.filter((item) => !isPermission(item));
  if (unknown.length) return fail(400, "invalid_fields", `Unknown permission: ${unknown.join(", ")}.`);
  return [...new Set(value as Permission[])].sort();
}

/** Grants beyond what the actor has themselves are refused (a Super Admin has everything). */
function escalation(actor: StaffIdentity, added: Permission[]): Failure | null {
  if (isSuperAdmin(actor)) return null;
  const beyond = added.filter((permission) => !actor.permissions.includes(permission));
  return beyond.length ? fail(403, "permission_escalation", `You cannot grant permissions you do not have (${beyond.join(", ")}).`) : null;
}

/** Change a role's name, description, location scope or permissions, or archive or restore a custom role. */
export async function updateRole(
  db: Exec,
  actor: StaffIdentity,
  roleKey: string,
  input: { name?: unknown; description?: unknown; locationScope?: unknown; permissions?: unknown; archived?: unknown; reason?: unknown },
  now = new Date(),
): Promise<{ ok: true; role: RoleView } | Failure> {
  const refused = editRefusal(actor, roleKey);
  if (refused) return refused;
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  return db.transaction(async (tx) => {
    const [role] = await tx.select().from(roles).where(eq(roles.key, roleKey)).for("update");
    if (!role) return fail(404, "not_found", "No such role.");
    const before = (await tx.select().from(rolePermissions).where(eq(rolePermissions.roleKey, roleKey))).map((row) => row.permission).filter(isPermission).sort();
    const next: Partial<typeof roles.$inferInsert> = { updatedAt: now };
    if (input.name !== undefined) {
      if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 60) return fail(400, "invalid_fields", "A role name is 1 to 60 characters.");
      next.name = input.name.trim();
    }
    if (input.description !== undefined) next.description = typeof input.description === "string" ? input.description.trim().slice(0, 300) : "";
    if (input.locationScope !== undefined) {
      if (input.locationScope !== "all" && input.locationScope !== "assigned") return fail(400, "invalid_fields", 'Location access is "all" or "assigned".');
      next.locationScope = input.locationScope;
    }
    if (input.archived !== undefined) {
      if (role.isDefault) return fail(409, "default_role", "Default roles cannot be archived. Remove their permissions instead.");
      if (input.archived === true) {
        const [member] = await tx.select({ id: staffUsers.id }).from(staffUsers).where(and(eq(staffUsers.roleKey, roleKey), isNull(staffUsers.disabledAt))).limit(1);
        if (member) return fail(409, "role_in_use", "Move everyone off this role before archiving it.");
      }
      next.archivedAt = input.archived === true ? now : null;
    }
    let after = before;
    if (input.permissions !== undefined) {
      const cleaned = cleanPermissions(input.permissions);
      if (!Array.isArray(cleaned)) return cleaned;
      const added = cleaned.filter((permission) => !before.includes(permission));
      const removed = before.filter((permission) => !cleaned.includes(permission));
      const blocked = escalation(actor, [...added, ...removed]);
      if (blocked) return blocked;
      await tx.delete(rolePermissions).where(eq(rolePermissions.roleKey, roleKey));
      if (cleaned.length) await tx.insert(rolePermissions).values(cleaned.map((permission) => ({ roleKey, permission, grantedBy: actor.id, grantedAt: now })));
      after = cleaned;
    }
    await tx.update(roles).set(next).where(eq(roles.key, roleKey));
    await audit(tx, {
      actor,
      action: "role.updated",
      entityType: "role",
      entityId: roleKey,
      reason: reason || undefined,
      before: { name: role.name, locationScope: role.locationScope, archived: role.archivedAt != null, permissions: before },
      after: { name: next.name ?? role.name, locationScope: next.locationScope ?? role.locationScope, archived: input.archived ?? role.archivedAt != null, permissions: after },
    });
    const { roles: all } = await listRoles(tx, actor);
    return { ok: true as const, role: all.find((row) => row.key === roleKey)! };
  });
}

/** Add a custom role. */
export async function createRole(
  db: Exec,
  actor: StaffIdentity,
  input: { key?: unknown; name?: unknown; description?: unknown; locationScope?: unknown; permissions?: unknown },
  now = new Date(),
): Promise<{ ok: true; role: RoleView } | Failure> {
  const key = typeof input.key === "string" ? input.key.trim().toLowerCase() : "";
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(key) || !name || name.length > 60) {
    return fail(400, "invalid_fields", "A role needs a key (lowercase letters, digits and _, starting with a letter) and a name up to 60 characters.");
  }
  const locationScope = input.locationScope === "all" ? "all" : "assigned";
  const permissions = cleanPermissions(input.permissions ?? []);
  if (!Array.isArray(permissions)) return permissions;
  const blocked = escalation(actor, permissions);
  if (blocked) return blocked;
  try {
    return await db.transaction(async (tx) => {
      await tx.insert(roles).values({ key, name, description: typeof input.description === "string" ? input.description.trim().slice(0, 300) : "", locationScope, createdAt: now, updatedAt: now });
      if (permissions.length) await tx.insert(rolePermissions).values(permissions.map((permission) => ({ roleKey: key, permission, grantedBy: actor.id, grantedAt: now })));
      await audit(tx, { actor, action: "role.created", entityType: "role", entityId: key, after: { name, locationScope, permissions } });
      const { roles: all } = await listRoles(tx, actor);
      return { ok: true as const, role: all.find((row) => row.key === key)! };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "duplicate_role", "A role with that key already exists.");
    throw error;
  }
}
