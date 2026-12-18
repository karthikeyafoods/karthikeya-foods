/**
 * Staff settings the store needs before a pack can sell online: its GST rate,
 * HSN code and delivery rules, and dated offer codes.
 */
import { eq } from "drizzle-orm";
import { audit } from "../audit";
import type { Actor } from "../catalogue-store";
import { coupons, variants } from "../db/schema";
import { can } from "../roles";
import { fail, isUniqueViolation, type Exec, type Failure } from "./common";

/** GST slabs in basis points (0%, 5%, 12%, 18%). */
export const TAX_RATES_BP = [0, 500, 1200, 1800] as const;

export async function savePackSettings(
  db: Exec,
  actor: Actor,
  sku: string,
  input: { taxRateBasisPoints?: unknown; hsnCode?: unknown; deliveryRules?: unknown },
): Promise<{ ok: true } | Failure> {
  const [variant] = await db.select().from(variants).where(eq(variants.sku, sku)).limit(1);
  if (!variant) return fail(404, "not_found", "No pack with that SKU.");
  const next: Partial<typeof variants.$inferInsert> = {};
  if (input.taxRateBasisPoints !== undefined) {
    if (!(TAX_RATES_BP as readonly unknown[]).includes(input.taxRateBasisPoints)) return fail(400, "invalid_fields", `GST rate must be one of ${TAX_RATES_BP.join(", ")} basis points.`);
    next.taxRateBasisPoints = input.taxRateBasisPoints as number;
  }
  if (input.hsnCode !== undefined) {
    if (input.hsnCode !== null && (typeof input.hsnCode !== "string" || !/^\d{4,8}$/.test(input.hsnCode))) return fail(400, "invalid_fields", "HSN code must be 4 to 8 digits.");
    next.hsnCode = input.hsnCode as string | null;
  }
  if (input.deliveryRules !== undefined) {
    const rules = input.deliveryRules as { allowedPinPrefixes?: unknown; blockedPins?: unknown } | null;
    const list = (value: unknown, re: RegExp) => value === undefined || (Array.isArray(value) && value.every((item) => typeof item === "string" && re.test(item)));
    if (rules !== null && (typeof rules !== "object" || !list(rules.allowedPinPrefixes, /^\d{1,6}$/) || !list(rules.blockedPins, /^\d{6}$/))) {
      return fail(400, "invalid_fields", "Delivery rules take allowedPinPrefixes (1–6 digits each) and blockedPins (6 digits each).");
    }
    next.deliveryRules = rules;
  }
  if (Object.keys(next).length === 0) return fail(400, "invalid_fields", "Nothing to change.");
  await db.update(variants).set(next).where(eq(variants.id, variant.id));
  await audit(db, {
    actor,
    action: "pack.settings_changed",
    entityType: "variant",
    entityId: sku,
    before: { taxRateBasisPoints: variant.taxRateBasisPoints, hsnCode: variant.hsnCode, deliveryRules: variant.deliveryRules },
    after: next,
  });
  return { ok: true };
}

export async function createCoupon(
  db: Exec,
  actor: Actor,
  input: Record<string, unknown>,
): Promise<{ ok: true; code: string } | Failure> {
  const code = typeof input.code === "string" ? input.code.trim().toUpperCase() : "";
  const startsAt = typeof input.startsAt === "string" ? new Date(input.startsAt) : null;
  const endsAt = typeof input.endsAt === "string" ? new Date(input.endsAt) : null;
  const kind = input.kind;
  const value = input.value;
  if (!/^[A-Z0-9]{3,20}$/.test(code)) return fail(400, "invalid_fields", "Codes are 3–20 letters or numbers.");
  if (kind !== "percent" && kind !== "flat") return fail(400, "invalid_fields", "Kind is percent or flat.");
  if (!Number.isInteger(value) || (value as number) <= 0 || (kind === "percent" && (value as number) > 10_000)) {
    return fail(400, "invalid_fields", "Value is whole paise (flat) or basis points up to 10000 (percent).");
  }
  if (!startsAt || !endsAt || Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
    return fail(400, "invalid_fields", "Give a start and an end time, the end after the start.");
  }
  const skus = Array.isArray(input.skus) ? input.skus.filter((sku): sku is string => typeof sku === "string") : [];
  const maxUses = input.maxUses == null ? null : input.maxUses;
  const minSubtotalPaise = input.minSubtotalPaise ?? 0;
  if ((maxUses !== null && (!Number.isInteger(maxUses) || (maxUses as number) < 1)) || !Number.isInteger(minSubtotalPaise) || (minSubtotalPaise as number) < 0) {
    return fail(400, "invalid_fields", "Max uses and minimum basket must be whole numbers.");
  }
  const channel = input.channel === undefined ? "website" : input.channel;
  if (channel !== "website") return fail(400, "invalid_fields", "Offer codes work on the website only for now.");
  const budgetPaise = input.budgetPaise == null || input.budgetPaise === "" ? null : input.budgetPaise;
  if (budgetPaise !== null && (!Number.isInteger(budgetPaise) || (budgetPaise as number) < 1)) return fail(400, "invalid_fields", "Budget is whole paise, 1 or more.");
  const ownerApproves = can(actor, "offers.approve");
  try {
    await db.insert(coupons).values({
      code,
      kind,
      value: value as number,
      skus,
      minSubtotalPaise: minSubtotalPaise as number,
      startsAt,
      endsAt,
      maxUses: maxUses as number | null,
      campaignId: typeof input.campaignId === "string" ? input.campaignId.trim() || null : null,
      channel,
      budgetPaise: budgetPaise as number | null,
      createdBy: actor.id,
      approvedBy: ownerApproves ? actor.id : null,
      approvedAt: ownerApproves ? new Date() : null,
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "duplicate_code", "That code already exists.");
    throw error;
  }
  await audit(db, { actor, action: "coupon.created", entityType: "coupon", entityId: code, after: { kind, value, skus, startsAt, endsAt, maxUses, budgetPaise, approved: ownerApproves } });
  return { ok: true, code };
}

/** Owner approves a drafted offer, or anyone allowed pauses/resumes one. */
export async function updateCoupon(
  db: Exec,
  actor: Actor,
  code: string,
  change: { approve?: unknown; active?: unknown },
): Promise<{ ok: true } | Failure> {
  const [coupon] = await db.select().from(coupons).where(eq(coupons.code, code.trim().toUpperCase())).limit(1);
  if (!coupon) return fail(404, "not_found", "No offer with that code.");
  const next: Partial<typeof coupons.$inferInsert> = {};
  if (change.approve === true) {
    if (!can(actor, "offers.approve")) return fail(403, "owner_required", "Only the owner or an admin approves offers.");
    if (coupon.approvedAt) return fail(409, "already_approved", "This offer is already approved.");
    next.approvedBy = actor.id;
    next.approvedAt = new Date();
  }
  if (typeof change.active === "boolean") next.active = change.active;
  if (Object.keys(next).length === 0) return fail(400, "invalid_fields", "Nothing to change.");
  await db.update(coupons).set(next).where(eq(coupons.code, coupon.code));
  await audit(db, { actor, action: change.approve === true ? "coupon.approved" : "coupon.updated", entityType: "coupon", entityId: coupon.code, before: { active: coupon.active, approved: coupon.approvedAt != null }, after: next });
  return { ok: true };
}
