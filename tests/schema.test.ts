import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lots, orders, priceRevisions, products, stockMovements, variants } from "@/lib/db/schema";
import { freshDb } from "./helpers";

let handle: Awaited<ReturnType<typeof freshDb>>;
let variantId: string;

beforeAll(async () => {
  handle = await freshDb();
  const [product] = await handle.db
    .insert(products)
    .values({ slug: "palli-karam-podi", category: "podi" })
    .returning({ id: products.id });
  const [variant] = await handle.db
    .insert(variants)
    .values({ productId: product.id, sku: "KF-PALLI-100", weightGrams: 100 })
    .returning({ id: variants.id });
  variantId = variant.id;
});
afterAll(() => handle.close());

/** Drizzle wraps driver errors; the Postgres message is on the cause. */
async function dbError(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const cause = (error as { cause?: { message?: string } }).cause;
    return `${(error as Error).message} ${cause?.message ?? ""}`;
  }
  throw new Error("Expected the database to refuse this write.");
}

describe("database rules", () => {
  it("stores the Palli Karam MRP as 13,900 paise", async () => {
    await handle.db.insert(priceRevisions).values({ variantId, revision: 1, mrpPaise: 13_900 });
    const [row] = await handle.db.select().from(priceRevisions);
    expect(row.mrpPaise).toBe(13_900);
    expect(row.sellingPricePaise).toBeNull();
  });

  it("refuses a selling price above the MRP", async () => {
    const message = await dbError(
      handle.db.insert(priceRevisions).values({ variantId, revision: 2, mrpPaise: 13_900, sellingPricePaise: 14_000 }),
    );
    expect(message).toMatch(/selling_within_mrp/);
  });

  it("refuses a selling price with no MRP", async () => {
    const message = await dbError(handle.db.insert(priceRevisions).values({ variantId, revision: 3, sellingPricePaise: 100 }));
    expect(message).toMatch(/selling_within_mrp/);
  });

  it("requires a reason for write-offs and adjustments", async () => {
    const [lot] = await handle.db
      .insert(lots)
      .values({ lotCode: "PK-2612-01", variantId, bestBefore: "2027-06-01" })
      .returning({ id: lots.id });
    await handle.db.insert(stockMovements).values({ lotId: lot.id, kind: "receive", quantity: 20 });
    const message = await dbError(handle.db.insert(stockMovements).values({ lotId: lot.id, kind: "write_off", quantity: -1 }));
    expect(message).toMatch(/movement_reason_required/);
  });

  it("refuses the same channel order twice", async () => {
    const row = {
      reference: "KF-R-1",
      channel: "retail" as const,
      externalOrderId: "SHOP-77",
      merchandiseGrossPaise: 10_000,
      grandTotalPaise: 10_500,
    };
    await handle.db.insert(orders).values(row);
    const message = await dbError(handle.db.insert(orders).values({ ...row, reference: "KF-R-2" }));
    expect(message).toMatch(/orders_channel_external_idx|duplicate key/);
  });
});
