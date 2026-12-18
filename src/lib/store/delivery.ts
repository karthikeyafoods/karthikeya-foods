/**
 * Delivery (sign-off: PIN serviceability). The owner keeps the list of PIN
 * codes the business delivers to, each with its delivery fee. A pack may
 * also carry its own rules (for example pickles only to nearby PINs); an
 * order ships as one parcel, so every line must be allowed to the PIN.
 */
import { asc, eq } from "drizzle-orm";
import { audit } from "../audit";
import type { Actor } from "../catalogue-store";
import { serviceablePins } from "../db/schema";
import { fail, isPin, type Exec, type Failure } from "./common";

export type PinCheck =
  | { status: "invalid" }
  | { status: "unserviceable"; pin: string }
  | { status: "serviceable"; pin: string; feePaise: number; etaDays: number | null };

export async function checkPin(db: Exec, pin: unknown): Promise<PinCheck> {
  const value = typeof pin === "string" ? pin.trim() : "";
  if (!isPin(value)) return { status: "invalid" };
  const [row] = await db.select().from(serviceablePins).where(eq(serviceablePins.pin, value)).limit(1);
  if (!row || !row.active) return { status: "unserviceable", pin: value };
  return { status: "serviceable", pin: value, feePaise: row.feePaise, etaDays: row.etaDays };
}

/** Per-pack rules: `{ "allowedPinPrefixes": ["50"], "blockedPins": ["500004"] }`. */
export type DeliveryRules = { allowedPinPrefixes?: string[]; blockedPins?: string[] };

export function packShipsTo(rules: unknown, pin: string): boolean {
  if (!rules || typeof rules !== "object") return true;
  const { allowedPinPrefixes, blockedPins } = rules as DeliveryRules;
  if (Array.isArray(blockedPins) && blockedPins.includes(pin)) return false;
  if (Array.isArray(allowedPinPrefixes) && allowedPinPrefixes.length > 0) {
    return allowedPinPrefixes.some((prefix) => typeof prefix === "string" && pin.startsWith(prefix));
  }
  return true;
}

// ---------------------------------------------------------------- staff

export async function listPins(db: Exec) {
  return db.select().from(serviceablePins).orderBy(asc(serviceablePins.pin));
}

/** Add or change PINs. Rows are all checked first; any bad row stops the save. */
export async function savePins(
  db: Exec,
  actor: Actor,
  rows: unknown,
): Promise<{ ok: true; saved: number } | Failure> {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 5000) return fail(400, "invalid_fields", "Send 1 to 5000 PIN rows.");
  const parsed: Array<typeof serviceablePins.$inferInsert> = [];
  const problems: Array<{ row: number; reason: string }> = [];
  rows.forEach((raw, index) => {
    const row = (raw ?? {}) as Record<string, unknown>;
    const pin = typeof row.pin === "string" ? row.pin.trim() : typeof row.pin === "number" ? String(row.pin) : "";
    const feePaise = row.feePaise;
    const etaDays = row.etaDays ?? null;
    if (!isPin(pin)) problems.push({ row: index + 1, reason: "PIN must be 6 digits." });
    else if (!Number.isSafeInteger(feePaise) || (feePaise as number) < 0 || (feePaise as number) > 2147483647) problems.push({ row: index + 1, reason: "Provide the confirmed fee in whole paise. Use 0 only for free delivery." });
    else if (etaDays !== null && (!Number.isInteger(etaDays) || (etaDays as number) < 0)) problems.push({ row: index + 1, reason: "Delivery days must be a whole number." });
    else parsed.push({ pin, feePaise: feePaise as number, etaDays: etaDays as number | null, active: row.active !== false, updatedAt: new Date() });
  });
  if (problems.length > 0) return fail(422, "invalid_rows", "Some rows need fixing. Nothing was saved.", problems);
  await db.transaction(async (tx) => {
    for (const row of parsed) {
      await tx
        .insert(serviceablePins)
        .values(row)
        .onConflictDoUpdate({ target: serviceablePins.pin, set: { feePaise: row.feePaise, etaDays: row.etaDays, active: row.active, updatedAt: row.updatedAt } });
    }
    await audit(tx, { actor, action: "delivery.pins_saved", entityType: "serviceable_pins", after: { count: parsed.length } });
  });
  return { ok: true, saved: parsed.length };
}
