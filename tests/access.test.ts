/**
 * Phases 5 and 6: roles, the editable permission matrix, ownership
 * protection, the safe migration of existing staff, and location access.
 * All people, emails and locations are TEST DATA.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { authorise, createStaff, signIn, staffIdentity, updateStaff, type StaffIdentity } from "@/lib/auth/staff";
import { rolePermissions, staffUsers } from "@/lib/db/schema";
import { ALL_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS, DEFAULT_ROLES, can } from "@/lib/roles";
import { createRole, listRoles, updateRole } from "@/lib/store/access";
import { canUseLocation, createLocation, listLocations, saveCounter, updateLocation } from "@/lib/store/locations";
import { freshDb } from "./helpers";

const PASSWORD = "a-long-test-password";
const now = new Date("2026-12-05T10:00:00Z");
let handle: Awaited<ReturnType<typeof freshDb>>;
let owner: StaffIdentity;
let admin: StaffIdentity;

async function person(email: string, role: string, locationIds: string[] = []) {
  return createStaff(handle.db, { email, name: email.split("@")[0], role, password: PASSWORD, locationIds }, owner ?? null);
}

/** Sign in (development: no authenticator) and return a session token. */
async function token(email: string) {
  const result = await signIn(handle.db, { email, password: PASSWORD }, now, { skipMfa: true });
  if (!result.ok) throw new Error(result.message);
  return result.token;
}

beforeAll(async () => {
  handle = await freshDb();
  owner = await createStaff(handle.db, { email: "owner@kf.test", name: "Owner", role: "owner", password: PASSWORD }, null);
  admin = await person("admin@kf.test", "admin");
});
afterAll(() => handle.close());

describe("default roles and the migration", () => {
  it("loads every default role with its default permissions", async () => {
    const { roles } = await listRoles(handle.db, owner);
    expect(roles.map((role) => role.key).sort()).toEqual(DEFAULT_ROLES.map((role) => role.key).sort());
    for (const role of DEFAULT_ROLES) {
      const loaded = roles.find((row) => row.key === role.key)!;
      expect([...loaded.permissions].sort()).toEqual([...DEFAULT_ROLE_PERMISSIONS[role.key]].sort());
    }
  });

  it("moves existing staff to the matching new role without losing access", async () => {
    const dir = path.join(process.cwd(), "drizzle");
    const files = readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();
    const client = new PGlite();
    const run = async (file: string) => {
      for (const statement of readFileSync(path.join(dir, file), "utf8").split("--> statement-breakpoint")) {
        if (statement.trim()) await client.exec(statement);
      }
    };
    try {
      for (const file of files.filter((name) => name < "0006")) await run(file);
      await client.exec(`insert into staff_users (email, name, role, password_hash) values
        ('o@kf.test', 'TEST owner', 'owner', 'x'), ('f@kf.test', 'TEST finance', 'finance', 'x'),
        ('p@kf.test', 'TEST packer', 'fulfilment', 'x'), ('m@kf.test', 'TEST marketing', 'marketing', 'x')`);
      for (const file of files.filter((name) => name >= "0006")) await run(file);
      const result = await client.query<{ role: string; role_key: string }>("select role, role_key from staff_users order by email");
      expect(Object.fromEntries(result.rows.map((row) => [row.role, row.role_key]))).toEqual({ owner: "super_admin", finance: "accountant", fulfilment: "fulfilment", marketing: "marketing" });
    } finally {
      await client.close();
    }
  });

  it("gives each legacy role the same permissions it had before", () => {
    const before: Record<string, string[]> = {
      finance: ["catalogue.view", "catalogue.view_private_prices", "catalogue.export_prices", "catalogue.edit_prices", "catalogue.import", "orders.view", "orders.import", "finance.manage", "marketing.spend", "reports.full", "reports.aggregate"],
      fulfilment: ["catalogue.view", "orders.view", "orders.import", "inventory.manage", "fulfilment.dispatch"],
      marketing: ["catalogue.view", "catalogue.edit_content", "offers.manage", "marketing.spend", "reports.aggregate"],
    };
    for (const [role, permissions] of Object.entries(before)) {
      for (const permission of permissions) expect(can(role as "finance", permission as "orders.view"), `${role} ${permission}`).toBe(true);
    }
    expect(can("fulfilment", "refunds.approve")).toBe(false);
    expect(can("marketing", "reports.full")).toBe(false);
  });
});

describe("permissions are enforced on the server", () => {
  it("lets a cashier bill but not see costs, profit, full reports, prices or staff", async () => {
    await person("cashier@kf.test", "cashier");
    const session = await token("cashier@kf.test");
    expect(await authorise(handle.db, session, "pos.bill", now)).toMatchObject({ ok: true });
    for (const permission of ["costs.view", "profit.view", "reports.full", "catalogue.edit_prices", "staff.manage", "catalogue.export_prices"] as const) {
      expect(await authorise(handle.db, session, permission, now), permission).toMatchObject({ ok: false, code: "forbidden" });
    }
  });

  it("keeps the auditor read-only", async () => {
    await person("auditor@kf.test", "auditor");
    const session = await token("auditor@kf.test");
    expect(await authorise(handle.db, session, "audit.view", now)).toMatchObject({ ok: true });
    for (const permission of ["refunds.approve", "catalogue.publish", "inventory.manage", "finance.manage", "orders.cancel"] as const) {
      expect(await authorise(handle.db, session, permission, now), permission).toMatchObject({ ok: false });
    }
  });

  it("applies a matrix change to the next request, without signing in again", async () => {
    const session = await token("cashier@kf.test");
    expect(await authorise(handle.db, session, "customers.view", now)).toMatchObject({ ok: false });
    const cashier = (await listRoles(handle.db, owner)).roles.find((role) => role.key === "cashier")!;
    expect(await updateRole(handle.db, owner, "cashier", { permissions: [...cashier.permissions, "customers.view"], reason: "TEST" }, now)).toMatchObject({ ok: true });
    expect(await authorise(handle.db, session, "customers.view", now)).toMatchObject({ ok: true });
  });

  it("gives the Super Admin every permission, including ones not in the table", async () => {
    await handle.db.delete(rolePermissions).where(eq(rolePermissions.roleKey, "super_admin"));
    const session = await token("owner@kf.test");
    for (const permission of ALL_PERMISSIONS) expect(await authorise(handle.db, session, permission, now)).toMatchObject({ ok: true });
  });
});

describe("ownership cannot be taken or lost", () => {
  it("stops an admin from making anyone Super Admin or Admin, or touching a Super Admin", async () => {
    const target = await person("target@kf.test", "cashier");
    expect(await updateStaff(handle.db, admin, target.id, { role: "super_admin" }, now)).toMatchObject({ ok: false, code: "super_admin_required" });
    expect(await updateStaff(handle.db, admin, target.id, { role: "admin" }, now)).toMatchObject({ ok: false, code: "super_admin_required" });
    expect(await updateStaff(handle.db, admin, owner.id, { disabled: true }, now)).toMatchObject({ ok: false, code: "super_admin_required" });
    expect(await updateStaff(handle.db, admin, admin.id, { role: "super_admin" }, now)).toMatchObject({ ok: false, code: "self_change" });
    expect(await updateStaff(handle.db, admin, target.id, { role: "store_manager" }, now)).toMatchObject({ ok: true });
  });

  it("stops anyone editing the Super Admin role, an admin editing the Admin role, or anyone editing their own role", async () => {
    expect(await updateRole(handle.db, owner, "super_admin", { permissions: [] }, now)).toMatchObject({ ok: false, code: "protected_role" });
    expect(await updateRole(handle.db, admin, "admin", { permissions: ALL_PERMISSIONS }, now)).toMatchObject({ ok: false, code: "super_admin_required" });
    const manager = await person("manager@kf.test", "store_manager");
    expect(await updateRole(handle.db, manager, "store_manager", { permissions: ["staff.manage"] }, now)).toMatchObject({ ok: false, code: "self_change" });
  });

  it("refuses to grant a permission the granter does not have", async () => {
    const lead = await createRole(handle.db, owner, { key: "test_lead", name: "TEST lead", permissions: ["roles.manage", "staff.manage", "pos.bill"] }, now);
    expect(lead).toMatchObject({ ok: true });
    const leader = await person("lead@kf.test", "test_lead");
    expect(await updateRole(handle.db, leader, "cashier", { permissions: ["pos.bill", "refunds.approve"] }, now)).toMatchObject({ ok: false, code: "permission_escalation" });
    expect(await createRole(handle.db, leader, { key: "test_wide", name: "TEST wide", permissions: ["finance.manage"] }, now)).toMatchObject({ ok: false, code: "permission_escalation" });
    const someone = await person("someone@kf.test", "cashier");
    expect(await updateStaff(handle.db, leader, someone.id, { role: "accountant" }, now)).toMatchObject({ ok: false, code: "permission_escalation" });
  });

  it("keeps at least one active Super Admin, and lets an owner hand over ownership", async () => {
    const second = await createStaff(handle.db, { email: "owner2@kf.test", name: "Owner Two", role: "super_admin", password: PASSWORD }, owner);
    expect(await updateStaff(handle.db, second, owner.id, { role: "admin" }, now)).toMatchObject({ ok: true });
    expect(await updateStaff(handle.db, (await staffIdentity(handle.db, (await handle.db.select().from(staffUsers).where(eq(staffUsers.id, owner.id)))[0])), second.id, { role: "admin" }, now)).toMatchObject({ ok: false });
    // Owner Two is now the only Super Admin; another Super Admin cannot be removed below one.
    const third = await createStaff(handle.db, { email: "owner3@kf.test", name: "Owner Three", role: "super_admin", password: PASSWORD }, second);
    expect(await updateStaff(handle.db, third, second.id, { disabled: true }, now)).toMatchObject({ ok: true });
    expect(await updateStaff(handle.db, second, third.id, { disabled: true }, now)).toMatchObject({ ok: false, code: "last_owner" });
    owner = third;
  });

  it("records every role change in the audit log", async () => {
    const rows = await handle.db.query.auditEvents.findMany();
    expect(rows.some((row) => row.action === "role.updated" && row.entityId === "cashier")).toBe(true);
    expect(rows.some((row) => row.action === "staff.updated")).toBe(true);
  });
});

describe("locations", () => {
  it("creates locations and counters, with validation", async () => {
    expect(await createLocation(handle.db, owner, { code: "test-store-a", name: "TEST Store A", kind: "store", pin: "500001", invoicePrefix: "TSA" }, now)).toMatchObject({ ok: true, location: { code: "TEST-STORE-A" } });
    expect(await createLocation(handle.db, owner, { code: "TEST-STORE-B", name: "TEST Store B", kind: "store" }, now)).toMatchObject({ ok: true });
    expect(await createLocation(handle.db, owner, { code: "TEST-WH", name: "TEST Warehouse", kind: "warehouse" }, now)).toMatchObject({ ok: true });
    expect(await createLocation(handle.db, owner, { code: "TEST-STORE-A", name: "Duplicate", kind: "store" }, now)).toMatchObject({ ok: false, code: "duplicate_code" });
    expect(await createLocation(handle.db, owner, { code: "x", name: "Bad", kind: "moon" }, now)).toMatchObject({ ok: false, code: "invalid_fields" });
    expect(await createLocation(handle.db, owner, { code: "TEST-BAD-PIN", name: "Bad", kind: "store", pin: "12" }, now)).toMatchObject({ ok: false, code: "invalid_fields" });
    expect(await saveCounter(handle.db, owner, "TEST-STORE-A", { code: "C1", name: "Counter 1" })).toMatchObject({ ok: true });
    expect(await saveCounter(handle.db, owner, "TEST-WH", { code: "C1", name: "Counter 1" })).toMatchObject({ ok: false, code: "not_a_store" });
  });

  it("shows a store manager only their stores, and refuses the others", async () => {
    const all = await listLocations(handle.db, owner);
    const storeA = all.find((row) => row.code === "TEST-STORE-A")!;
    const storeB = all.find((row) => row.code === "TEST-STORE-B")!;
    const manager = await person("store-a@kf.test", "store_manager", [storeA.id]);
    expect(manager.locationScope).toBe("assigned");
    expect((await listLocations(handle.db, manager)).map((row) => row.code)).toEqual(["TEST-STORE-A"]);
    expect(canUseLocation(manager, storeB.id)).toBe(false);
    const withManage = { ...manager, permissions: [...manager.permissions, "locations.manage" as const] };
    expect(await updateLocation(handle.db, withManage, "TEST-STORE-B", { name: "Taken over" }, now)).toMatchObject({ ok: false, code: "location_forbidden" });
    expect(await updateLocation(handle.db, withManage, "TEST-STORE-A", { phone: "98765 43210" }, now)).toMatchObject({ ok: true });
  });

  it("drops a closed location from everyone's list and from a manager's access", async () => {
    const manager = (await listRoles(handle.db, owner)).roles.find((role) => role.key === "store_manager")!;
    expect(manager.locationScope).toBe("assigned");
    expect(await updateLocation(handle.db, owner, "TEST-STORE-A", { active: false }, now)).toMatchObject({ ok: true });
    const [row] = await handle.db.select().from(staffUsers).where(eq(staffUsers.email, "store-a@kf.test"));
    const identity = await staffIdentity(handle.db, row);
    expect(identity.locationIds).toEqual([]);
    expect((await listLocations(handle.db, owner)).some((location) => location.code === "TEST-STORE-A")).toBe(false);
    expect((await listLocations(handle.db, owner, { includeInactive: true })).some((location) => location.code === "TEST-STORE-A")).toBe(true);
  });
});
