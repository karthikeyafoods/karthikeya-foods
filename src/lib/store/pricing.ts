/**
 * Price arithmetic (sign-off: Orders, Offers). All integer paise.
 *
 * Shelf prices include GST, so the tax inside a line is
 *   round(net × rate / (10000 + rate))   with the rate in basis points.
 * Coupon discounts come off the tax-inclusive line before tax is worked out.
 */
import { coupons } from "../db/schema";

export function includedTax(amountPaise: number, rateBasisPoints: number): number {
  if (amountPaise <= 0 || rateBasisPoints <= 0) return 0;
  return Math.round((amountPaise * rateBasisPoints) / (10_000 + rateBasisPoints));
}

/** Split `total` across `weights` in proportion, whole paise, remainders to the largest shares. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((acc, weight) => acc + weight, 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);
  const exact = weights.map((weight) => (total * weight) / sum);
  const out = exact.map(Math.floor);
  let left = total - out.reduce((acc, value) => acc + value, 0);
  const order = exact.map((value, index) => ({ index, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    out[index] += 1;
    left -= 1;
  }
  return out;
}

export type Coupon = typeof coupons.$inferSelect;

/**
 * Per-line discounts for a coupon, or the reason it does not apply.
 * Empty `skus` on the coupon means it covers every pack.
 */
export function couponDiscounts(
  coupon: Coupon,
  lines: Array<{ sku: string; grossPaise: number }>,
  now: Date,
): { ok: true; discounts: number[] } | { ok: false; reason: string } {
  if (!coupon.active || !coupon.approvedAt || coupon.channel !== "website" || now < coupon.startsAt) return { ok: false, reason: "This code is not active." };
  if (now >= coupon.endsAt) return { ok: false, reason: "This code has ended." };
  if (coupon.maxUses != null && coupon.usedCount >= coupon.maxUses) return { ok: false, reason: "This code has been fully used." };
  const eligible = lines.map((line) => coupon.skus.length === 0 || coupon.skus.includes(line.sku));
  const eligibleGross = lines.reduce((sum, line, index) => sum + (eligible[index] ? line.grossPaise : 0), 0);
  if (eligibleGross === 0) return { ok: false, reason: "This code does not cover the packs in your basket." };
  if (eligibleGross < coupon.minSubtotalPaise) return { ok: false, reason: "Your basket is below this code's minimum." };
  if (coupon.kind === "percent") {
    const rate = Math.min(coupon.value, 10_000);
    return { ok: true, discounts: lines.map((line, index) => (eligible[index] ? Math.round((line.grossPaise * rate) / 10_000) : 0)) };
  }
  const flat = Math.min(coupon.value, eligibleGross);
  return { ok: true, discounts: allocate(flat, lines.map((line, index) => (eligible[index] ? line.grossPaise : 0))) };
}
