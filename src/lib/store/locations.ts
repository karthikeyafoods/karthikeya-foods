/**
 * Stores and locations: the central warehouse, the production kitchen, retail
 * stores with their billing counters, the online shop and wholesale. Each
 * keeps its own stock (see inventory) and its own sales and expenses.
 *
 * Location access: a role with location scope "all" sees every location; a
 * role with scope "assigned" sees only the locations assigned to that person.
 * Every location-specific action checks `canUseLocation` on the server.
 *
 * No real store is created here: the owner adds them (see OWNER_INPUTS_REQUIRED.md).
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import { audit } from "../audit";
import type { StaffIdentity } from "../auth/staff";
import { billingCounters, locations, staffLocations, staffUsers } from "../db/schema";
import { can } from "../roles";
import { fail, isPin, isUniqueViolation, normaliseEmail, normalisePhone, type Exec, type Failure } from "./common";

export const LOCATION_KINDS = ["warehouse", "kitchen", "store", "online", "wholesale"] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];
export const LOCATION_KIND_LABELS: Record<LocationKind, string> = {
  warehouse: "Central warehouse",
  kitchen: "Production kitchen",
  store: "Retail store",
  online: "Online shop",
  wholesale: "Wholesale distribution",
};

type LocationRow = typeof locations.$inferSelect;
type Who = Pick<StaffIdentity, "roleKey" | "permissions" | "locationScope" | "locationIds"> & { role?: StaffIdentity["role"] };

/** May this person act at this location? */
export function canUseLocation(who: Who, locationId: string): boolean {
  return who.locationScope === "all" || who.locationIds.includes(locationId);
}

/** A 403 unless this person may act at this location. */
export function locationRefusal(who: Who, locationId: string): Failure | null {
  return canUseLocation(who, locationId) ? null : fail(403, "location_forbidden", "You are not assigned to that location.");
}

function view(row: LocationRow, counters: Array<typeof billingCounters.$inferSelect>, staff: Array<{ locationId: string; staffId: string; name: string }>) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    kind: row.kind,
    kindLabel: LOCATION_KIND_LABELS[row.kind],
    address: { line1: row.addressLine1, line2: row.addressLine2, city: row.city, state: row.state, pin: row.pin },
    phone: row.phone,
    email: row.email,
    gstin: row.gstin,
    invoicePrefix: row.invoicePrefix,
    active: row.active,
    counters: counters.filter((counter) => counter.locationId === row.id).map((counter) => ({ id: counter.id, code: counter.code, name: counter.name, active: counter.active })),
    staff: staff.filter((member) => member.locationId === row.id).map((member) => ({ id: member.staffId, name: member.name })),
  };
}
export type LocationView = ReturnType<typeof view>;

/** Locations this person may see, with counters and assigned staff. */
export async function listLocations(db: Exec, who: Who, options: { includeInactive?: boolean } = {}): Promise<LocationView[]> {
  const rows = await db.select().from(locations).orderBy(asc(locations.kind), asc(locations.code));
  const visible = rows.filter((row) => canUseLocation(who, row.id) && (options.includeInactive || row.active));
  if (visible.length === 0) return [];
  const ids = visible.map((row) => row.id);
  const counters = await db.select().from(billingCounters).where(inArray(billingCounters.locationId, ids)).orderBy(asc(billingCounters.code));
  const staff = can(who, "staff.manage") || can(who, "locations.manage")
    ? await db
        .select({ locationId: staffLocations.locationId, staffId: staffUsers.id, name: staffUsers.name })
        .from(staffLocations)
        .innerJoin(staffUsers, eq(staffUsers.id, staffLocations.staffId))
        .where(inArray(staffLocations.locationId, ids))
    : [];
  return visible.map((row) => view(row, counters, staff));
}

type LocationInput = {
  code?: unknown; name?: unknown; kind?: unknown; addressLine1?: unknown; addressLine2?: unknown; city?: unknown; state?: unknown; pin?: unknown;
  phone?: unknown; email?: unknown; gstin?: unknown; invoicePrefix?: unknown; active?: unknown;
};

const optional = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);

/** Validated fields to write. Missing fields are left out (for updates). */
function parse(input: LocationInput, creating: boolean): Partial<typeof locations.$inferInsert> | Failure {
  const out: Partial<typeof locations.$inferInsert> = {};
  if (creating || input.code !== undefined) {
    const code = typeof input.code === "string" ? input.code.trim().toUpperCase() : "";
    if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(code)) return fail(400, "invalid_fields", "A location code is 2 to 20 capital letters, digits or hyphens, e.g. STORE-01.");
    out.code = code;
  }
  if (creating || input.name !== undefined) {
    const name = optional(input.name, 80);
    if (!name) return fail(400, "invalid_fields", "Give the location a name.");
    out.name = name;
  }
  if (creating || input.kind !== undefined) {
    if (!LOCATION_KINDS.includes(input.kind as LocationKind)) return fail(400, "invalid_fields", `The type is one of: ${LOCATION_KINDS.join(", ")}.`);
    out.kind = input.kind as LocationKind;
  }
  for (const [key, field] of [["addressLine1", "addressLine1"], ["addressLine2", "addressLine2"], ["city", "city"], ["state", "state"]] as const) {
    if (input[key] !== undefined) out[field] = optional(input[key], 120);
  }
  if (input.pin !== undefined) {
    const pin = optional(input.pin, 6);
    if (pin && !isPin(pin)) return fail(400, "invalid_fields", "A PIN code is 6 digits.");
    out.pin = pin;
  }
  if (input.phone !== undefined) {
    const raw = optional(input.phone, 20);
    const phone = raw ? normalisePhone(raw) : null;
    if (raw && !phone) return fail(400, "invalid_fields", "Enter a 10-digit phone number.");
    out.phone = phone;
  }
  if (input.email !== undefined) {
    const raw = optional(input.email, 120);
    const email = raw ? normaliseEmail(raw) : null;
    if (raw && !email) return fail(400, "invalid_fields", "Enter a valid email address.");
    out.email = email;
  }
  if (input.gstin !== undefined) {
    const gstin = optional(input.gstin, 15)?.toUpperCase() ?? null;
    if (gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin)) return fail(400, "invalid_fields", "A GSTIN is 15 characters, starting with the 2-digit state code.");
    out.gstin = gstin;
  }
  if (input.invoicePrefix !== undefined) {
    const prefix = optional(input.invoicePrefix, 12)?.toUpperCase() ?? null;
    if (prefix && !/^[A-Z0-9][A-Z0-9/-]{0,11}$/.test(prefix)) return fail(400, "invalid_fields", "An invoice prefix is up to 12 capital letters, digits, / or -.");
    out.invoicePrefix = prefix;
  }
  if (input.active !== undefined) {
    if (typeof input.active !== "boolean") return fail(400, "invalid_fields", "Active is true or false.");
    out.active = input.active;
  }
  return out;
}

export async function createLocation(db: Exec, actor: StaffIdentity, input: LocationInput, now = new Date()): Promise<{ ok: true; location: LocationView } | Failure> {
  const values = parse(input, true);
  if ("ok" in values) return values;
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx.insert(locations).values({ ...(values as typeof locations.$inferInsert), createdBy: actor.id, createdAt: now, updatedAt: now }).returning();
      await audit(tx, { actor, action: "location.created", entityType: "location", entityId: row.code, locationId: row.id, after: values });
      return { ok: true as const, location: view(row, [], []) };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "duplicate_code", "Another location already uses that code.");
    throw error;
  }
}

export async function updateLocation(db: Exec, actor: StaffIdentity, code: string, input: LocationInput, now = new Date()): Promise<{ ok: true; location: LocationView } | Failure> {
  const values = parse(input, false);
  if ("ok" in values) return values;
  if (Object.keys(values).length === 0) return fail(400, "invalid_fields", "Nothing to change.");
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx.select().from(locations).where(eq(locations.code, code.toUpperCase())).for("update");
      if (!row) return fail(404, "not_found", "No location with that code.");
      const refused = locationRefusal(actor, row.id);
      if (refused) return refused;
      const [updated] = await tx.update(locations).set({ ...values, updatedAt: now }).where(eq(locations.id, row.id)).returning();
      const before = Object.fromEntries(Object.keys(values).map((key) => [key, row[key as keyof LocationRow]]));
      await audit(tx, { actor, action: "location.updated", entityType: "location", entityId: updated.code, locationId: row.id, before, after: values });
      const [full] = await listLocations(tx, { ...actor, locationScope: "all" }, { includeInactive: true }).then((all) => all.filter((item) => item.id === row.id));
      return { ok: true as const, location: full };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "duplicate_code", "Another location already uses that code.");
    throw error;
  }
}

/** Add a billing counter to a store, or rename, pause or resume one. */
export async function saveCounter(
  db: Exec,
  actor: StaffIdentity,
  locationCode: string,
  input: { code?: unknown; name?: unknown; active?: unknown },
): Promise<{ ok: true } | Failure> {
  const code = typeof input.code === "string" ? input.code.trim().toUpperCase() : "";
  if (!/^[A-Z0-9][A-Z0-9-]{0,9}$/.test(code)) return fail(400, "invalid_fields", "A counter code is 1 to 10 capital letters, digits or hyphens, e.g. C1.");
  const [location] = await db.select().from(locations).where(eq(locations.code, locationCode.toUpperCase()));
  if (!location) return fail(404, "not_found", "No location with that code.");
  const refused = locationRefusal(actor, location.id);
  if (refused) return refused;
  if (location.kind !== "store") return fail(409, "not_a_store", "Billing counters belong to retail stores.");
  const name = optional(input.name, 60);
  const active = typeof input.active === "boolean" ? input.active : undefined;
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(billingCounters).where(and(eq(billingCounters.locationId, location.id), eq(billingCounters.code, code)));
    if (existing) {
      await tx.update(billingCounters).set({ ...(name ? { name } : {}), ...(active !== undefined ? { active } : {}) }).where(eq(billingCounters.id, existing.id));
    } else {
      if (!name) return fail(400, "invalid_fields", "Give the new counter a name.");
      await tx.insert(billingCounters).values({ locationId: location.id, code, name, active: active ?? true });
    }
    await audit(tx, { actor, action: existing ? "counter.updated" : "counter.created", entityType: "billing_counter", entityId: `${location.code}/${code}`, locationId: location.id, after: { name, active } });
    return { ok: true as const };
  });
}
