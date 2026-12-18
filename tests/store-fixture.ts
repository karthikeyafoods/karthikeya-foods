/**
 * A store ready to sell, for tests. Every price, PIN, lot and coupon here is
 * TEST DATA, not the owner's figures.
 */
import { createStaff } from "@/lib/auth/staff";
import { draftPrice, draftProduct, publishPrice, publishProduct, staffCatalogue, type Actor } from "@/lib/catalogue-store";
import { seedCatalogue } from "@/lib/catalogue-seed";
import type { Db } from "@/lib/db";
import { savePackSettings } from "@/lib/store/admin";
import { savePins } from "@/lib/store/delivery";
import { receiveLot, setLotState } from "@/lib/store/inventory";

export const TEST_PIN = "500001";
export const FAR_PIN = "110001";
export const UNLISTED_PIN = "999999";

export async function sell(db: Db, owner: Actor, slug: string, sku: string, mrpPaise: number, sellingPricePaise: number) {
  const row = (await staffCatalogue(db, true)).find((item) => item.slug === slug)!;
  const text = await draftProduct(db, owner, slug, {
    baseRevision: row.latestRevision,
    content: { ingredients: "TEST ingredients", storage: "TEST: store in a cool, dry place.", vegType: "veg" },
  });
  if (!text.ok) throw new Error(text.message);
  const price = await draftPrice(db, owner, sku, { baseRevision: row.packs[0].latestPrice?.revision ?? null, mrpPaise, sellingPricePaise, note: "TEST price" });
  if (!price.ok) throw new Error(price.message);
  for (const result of [await publishPrice(db, owner, sku, price.revision), await publishProduct(db, owner, slug, text.revision)]) {
    if (!result.ok) throw new Error(result.message);
  }
  const settings = await savePackSettings(db, owner, sku, { taxRateBasisPoints: 500 });
  if (!settings.ok) throw new Error(settings.message);
}

export async function stockLot(db: Db, owner: Actor, sku: string, lotCode: string, quantity: number, bestBefore = "2027-06-30", release = true) {
  const received = await receiveLot(db, owner, { sku, lotCode, quantity, bestBefore, packedOn: "2026-12-01" });
  if (!received.ok) throw new Error(received.message);
  if (release) {
    const released = await setLotState(db, owner, lotCode, "released", null, new Date("2026-12-05T06:00:00Z"));
    if (!released.ok) throw new Error(released.message);
  }
}

export async function readyStore(db: Db) {
  const owner = await createStaff(db, { email: "owner@kf.test", name: "Owner", role: "owner", password: "a-long-test-password" }, null);
  await seedCatalogue(db);
  await sell(db, owner, "palli-karam-podi", "KF-PALLI-100", 13_900, 12_900);
  await sell(db, owner, "horse-gram-podi", "KF-HORSE-100", 12_000, 12_000);
  const pins = await savePins(db, owner, [
    { pin: TEST_PIN, feePaise: 4_000, etaDays: 3 },
    { pin: FAR_PIN, feePaise: 9_000, etaDays: 6 },
  ]);
  if (!pins.ok) throw new Error(pins.message);
  await stockLot(db, owner, "KF-PALLI-100", "PK-LATE", 10, "2027-06-30");
  await stockLot(db, owner, "KF-PALLI-100", "PK-EARLY", 2, "2027-02-28");
  await stockLot(db, owner, "KF-HORSE-100", "HG-ONE", 1);
  return { owner };
}

export const CONTACT = { name: "Test Customer", email: "buyer@example.test", phone: "98765 43210" };
export const ADDRESS = { line1: "1 Test Street", line2: "", city: "Hyderabad", state: "Telangana" };

/** Place and pay a website order for TEST stock; returns the order number. */
export async function paidOrder(db: Db, lines: Array<{ sku: string; quantity: number }>, at: Date, email = "buyer@example.test"): Promise<string> {
  const { buildQuote, publicQuote } = await import("@/lib/store/quote");
  const { placeOrder, orderByReference } = await import("@/lib/store/orders");
  const { simulateTestPayment } = await import("@/lib/store/gateway");
  const { confirmCheckout } = await import("@/lib/store/payments");
  const quote = await buildQuote(db, { lines, pin: TEST_PIN }, at);
  if (!quote.ok) throw new Error(quote.message);
  const placed = await placeOrder(
    db,
    { idempotencyKey: `paid-${Math.random().toString(36).slice(2)}`, lines, pin: TEST_PIN, quoteVersion: publicQuote(quote).quoteVersion, contact: { ...CONTACT, email }, address: ADDRESS },
    at,
  );
  if (!placed.ok) throw new Error(placed.message);
  const row = (await orderByReference(db, placed.order.reference))!;
  const payment = simulateTestPayment(row.providerOrderId!, "captured")!;
  const confirmed = await confirmCheckout(db, row, { providerOrderId: row.providerOrderId, paymentId: payment.paymentId, signature: payment.signature }, at);
  if (!confirmed.ok || confirmed.status !== "paid") throw new Error("payment did not apply");
  return placed.order.reference;
}
