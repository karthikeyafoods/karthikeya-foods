/**
 * The sign-off's catalogue trial: import 12 draft 100 g podis, check the
 * ₹139 Palli Karam MRP and private trade rates across APIs and exports,
 * keep trial pickles unpublished, publish a test price, verify it from a
 * separate read, and roll back.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createStaff } from "@/lib/auth/staff";
import {
  draftPrice,
  draftProduct,
  getPublicProduct,
  importCatalogue,
  listPublicCatalogue,
  previewProduct,
  priceExportRows,
  publishPrice,
  publishProduct,
  rollback,
  sitemapEntries,
  staffCatalogue,
  type Actor,
} from "@/lib/catalogue-store";
import { seedCatalogue } from "@/lib/catalogue-seed";
import { auditEvents, lots, stockMovements, variants } from "@/lib/db/schema";
import { PODI_SHELF_LIFE_DAYS, PODI_STORAGE, shelfLifeText } from "@/lib/business";
import { freshDb } from "./helpers";

let handle: Awaited<ReturnType<typeof freshDb>>;
let owner: Actor;
let finance: Actor;
let marketing: Actor;

const PW = "a-long-test-password";

beforeAll(async () => {
  handle = await freshDb();
  owner = await createStaff(handle.db, { email: "o@kf.test", name: "Owner", role: "owner", password: PW }, null);
  finance = await createStaff(handle.db, { email: "f@kf.test", name: "Finance", role: "finance", password: PW }, null);
  marketing = await createStaff(handle.db, { email: "m@kf.test", name: "Marketing", role: "marketing", password: PW }, null);
});
afterAll(() => handle.close());

/** A separate read of the public catalogue, as a second device would make. */
async function secondDevice(slug = "palli-karam-podi") {
  return getPublicProduct(handle.db, slug);
}

describe("import and seed", () => {
  it("previews the first batch without writing anything", async () => {
    const { firstBatchRows } = await import("@/lib/catalogue-seed");
    const preview = await importCatalogue(handle.db, owner, firstBatchRows(), { dryRun: true });
    expect(preview).toMatchObject({ ok: true, dryRun: true, created: 0 });
    if (preview.ok) expect(preview.results.every((row) => row.ok && row.action === "create")).toBe(true);
    expect(await staffCatalogue(handle.db, true)).toEqual([]);
  });

  it("imports 12 draft 100 g podis and 2 draft trial pickles", async () => {
    const result = await seedCatalogue(handle.db);
    expect(result).toMatchObject({ ok: true, created: 14 });
    const rows = await staffCatalogue(handle.db, true);
    const podis = rows.filter((row) => row.category === "podi");
    expect(podis).toHaveLength(12);
    expect(podis.every((row) => row.publishState === "draft" && row.packs[0].weightGrams === 100)).toBe(true);
    expect(rows.filter((row) => row.category === "pickle").map((row) => row.slug).sort()).toEqual(["lemon-chilli", "mango-mustard"]);
  });

  it("is safe to run again", async () => {
    expect(await seedCatalogue(handle.db)).toMatchObject({ ok: true, created: 0 });
  });

  it("records the launch plan (200 packs) as planning numbers only, never as stock", async () => {
    const rows = await staffCatalogue(handle.db, true);
    const planned = rows.flatMap((row) => row.packs).reduce((sum, pack) => sum + (pack.plannedPacks ?? 0), 0);
    expect(planned).toBe(200);
    expect(await handle.db.select().from(lots)).toEqual([]);
    expect(await handle.db.select().from(stockMovements)).toEqual([]);
    expect(rows.filter((row) => ["avasagingala-podi", "kakarakaya-karam-podi"].includes(row.slug)).map((row) => [row.publishState, row.packs[0].plannedPacks])).toEqual([
      ["draft", null],
      ["draft", null],
    ]);
  });

  it("refuses the whole import when any row is wrong", async () => {
    const result = await importCatalogue(
      handle.db,
      owner,
      [
        { sku: "KF-NEW-100", slug: "new-podi", name: "New Podi", category: "podi", weightGrams: 100 },
        { sku: "KF-BAD-100", slug: "bad-podi", name: "Bad", category: "podi", mrpPaise: 100, sellingPricePaise: 200 },
        { sku: "KF-PALLI-100", slug: "someone-else", name: "Clash", category: "podi" },
      ],
      { dryRun: false },
    );
    expect(result).toMatchObject({ ok: true, dryRun: true, created: 0 });
    if (result.ok) {
      expect(result.results[1]).toMatchObject({ ok: false, reason: expect.stringMatching(/above the pack MRP/) });
      expect(result.results[2]).toMatchObject({ ok: false, reason: expect.stringMatching(/already belongs/) });
    }
    expect((await staffCatalogue(handle.db, false)).some((row) => row.slug === "new-podi")).toBe(false);
  });
});

describe("prices stay private and pending until published", () => {
  it("records Palli Karam at 13,900 paise MRP as a draft only", async () => {
    const palli = (await staffCatalogue(handle.db, true)).find((row) => row.slug === "palli-karam-podi")!;
    expect(palli.packs[0].latestPrice).toMatchObject({ revision: 1, mrpPaise: 13_900, sellingPricePaise: 13_900 });
    expect(palli.packs[0].livePrice).toBeNull();
  });

  it("shows customers nothing, hides empty categories and keeps the sitemap empty", async () => {
    const shop = await listPublicCatalogue(handle.db);
    expect(shop.products).toEqual([]);
    expect(shop.categories).toEqual([]);
    expect(await sitemapEntries(handle.db)).toEqual({ categories: [], categorySlugs: [], slugs: [] });
    expect(await secondDevice("mango-mustard")).toBeNull();
  });

  it("refuses stale edits and prices above MRP", async () => {
    expect(await draftPrice(handle.db, finance, "KF-PALLI-100", { baseRevision: null, sellingPricePaise: 12_900 })).toMatchObject({
      ok: false,
      code: "stale_revision",
    });
    expect(await draftPrice(handle.db, finance, "KF-PALLI-100", { baseRevision: 1, sellingPricePaise: 14_000 })).toMatchObject({
      ok: false,
      code: "invalid_price",
    });
    expect(await draftPrice(handle.db, finance, "KF-PALLI-100", { baseRevision: 1, sellingPricePaise: 129.5 })).toMatchObject({
      ok: false,
      code: "invalid_price",
    });
  });

  it("saves the owner's direct price and the private trade rate as a draft", async () => {
    expect(
      await draftPrice(handle.db, finance, "KF-PALLI-100", {
        baseRevision: 1,
        sellingPricePaise: 12_900,
        tradeRatePaise: 9_500,
        note: "Owner's direct and shopkeeper rates",
      }),
    ).toEqual({ ok: true, revision: 2 });
  });

  it("shows trade rates only to owner and finance views and exports", async () => {
    const privateView = JSON.stringify(await staffCatalogue(handle.db, true));
    const staffView = JSON.stringify(await staffCatalogue(handle.db, false));
    expect(privateView).toContain('"tradeRatePaise":9500');
    expect(staffView).not.toContain("tradeRate");
    const exportRow = (await priceExportRows(handle.db)).find((row) => row.sku === "KF-PALLI-100")!;
    expect(exportRow).toMatchObject({ draftPriceRevision: 2, draftSellingPricePaise: 12_900, draftTradeRatePaise: 9_500, mrpPaise: null });
  });
});

describe("publish, verify on a second read, and roll back", () => {
  it("only the owner publishes, and not before the product is complete", async () => {
    expect(await publishPrice(handle.db, finance, "KF-PALLI-100", 2)).toMatchObject({ ok: false, status: 403 });
    const early = await publishProduct(handle.db, owner, "palli-karam-podi", 1);
    expect(early).toMatchObject({ ok: false, code: "not_ready" });
    if (!early.ok) {
      expect(early.details).toEqual({
        // Storage and ingredients now come from the seed (owner, Dec 2026); the veg mark and prices do not.
        missing: ["Veg or non-veg mark", "KF-PALLI-100: published MRP", "KF-PALLI-100: published selling price"],
      });
    }
  });

  it("goes live after marketing drafts the text and the owner publishes price then product", async () => {
    expect(
      await draftProduct(handle.db, marketing, "palli-karam-podi", {
        baseRevision: 1,
        content: {
          description: "Roasted peanut and red chilli podi for hot rice and ghee.",
          ingredients: "Peanuts, red chilli, garlic, salt",
          storage: "Store in a cool, dry place. Use a dry spoon.",
          vegType: "veg",
        },
      }),
    ).toEqual({ ok: true, revision: 2 });
    expect(
      await draftProduct(handle.db, marketing, "palli-karam-podi", { baseRevision: 1, content: { name: "Late edit" } }),
    ).toMatchObject({ ok: false, code: "stale_revision" });

    expect(await publishPrice(handle.db, owner, "KF-PALLI-100", 2)).toEqual({ ok: true, revision: 2 });
    expect(await publishProduct(handle.db, owner, "palli-karam-podi", 2)).toEqual({ ok: true, revision: 2 });

    const live = await secondDevice();
    expect(live).toMatchObject({
      slug: "palli-karam-podi",
      name: "Palli Karam Podi",
      allergens: ["peanuts"],
      fromPricePaise: 12_900,
      variants: [{ sku: "KF-PALLI-100", weightGrams: 100, mrpPaise: 13_900, sellingPricePaise: 12_900, priced: true }],
    });
    expect(JSON.stringify(live)).not.toMatch(/trade|plannedPacks|cost/i);
  });

  it("updates the shop, search, categories and sitemap together", async () => {
    const shop = await listPublicCatalogue(handle.db, { category: "podi", q: "karam", sort: "price-asc" });
    expect(shop.categories).toEqual([
      { category: "podi", code: "podi", slug: "podis", name: "Podis", nameTe: null, description: "Andhra spice powders for hot rice, ghee, idli and dosa.", parentCode: null, codes: ["podi"], count: 1 },
    ]);
    expect(shop.filters).toEqual({ category: "podi", q: "karam", sort: "price-asc" });
    expect(shop.products.map((item) => item.slug)).toEqual(["palli-karam-podi"]);
    expect((await listPublicCatalogue(handle.db, { q: "peanut" })).products).toHaveLength(1);
    expect((await listPublicCatalogue(handle.db, { q: "pachadi" })).products).toEqual([]);
    expect(await sitemapEntries(handle.db)).toEqual({ categories: ["podi"], categorySlugs: ["podis"], slugs: ["palli-karam-podi"] });
    expect(JSON.stringify(shop)).not.toContain("trade");
  });

  it("previews a test price without changing what customers see", async () => {
    expect(await draftPrice(handle.db, owner, "KF-PALLI-100", { baseRevision: 2, sellingPricePaise: 11_900, note: "Test price" })).toEqual({
      ok: true,
      revision: 3,
    });
    const preview = await previewProduct(handle.db, "palli-karam-podi");
    if (!preview.ok) throw new Error(preview.message);
    expect(preview.preview.variants[0].sellingPricePaise).toBe(11_900);
    expect(preview.live?.variants[0].sellingPricePaise).toBe(12_900);
    expect((await secondDevice())?.fromPricePaise).toBe(12_900);
  });

  it("publishes the test price, then rolls it back with a reason, leaving stock alone", async () => {
    const [{ id: variantId }] = await handle.db.select({ id: variants.id }).from(variants).where(eq(variants.sku, "KF-PALLI-100"));
    const [lot] = await handle.db
      .insert(lots)
      .values({ lotCode: "PK-TRIAL-1", variantId, bestBefore: "2027-06-01", state: "released" })
      .returning({ id: lots.id });
    await handle.db.insert(stockMovements).values({ lotId: lot.id, kind: "receive", quantity: 20 });
    const onHand = async () =>
      (await handle.db.select({ n: sql<number>`coalesce(sum(${stockMovements.quantity}), 0)::int` }).from(stockMovements))[0].n;

    expect(await publishPrice(handle.db, owner, "KF-PALLI-100", 3)).toEqual({ ok: true, revision: 3 });
    expect((await secondDevice())?.fromPricePaise).toBe(11_900);

    expect(await rollback(handle.db, owner, "price", "KF-PALLI-100", "")).toMatchObject({ ok: false, status: 400 });
    expect(await rollback(handle.db, finance, "price", "KF-PALLI-100", "x")).toMatchObject({ ok: false, status: 403 });
    expect(await rollback(handle.db, owner, "price", "KF-PALLI-100", "Trial over")).toEqual({ ok: true, revision: 2 });
    expect((await secondDevice())?.fromPricePaise).toBe(12_900);
    expect(await onHand()).toBe(20);
  });

  it("rolls product text back to draft without touching stock", async () => {
    expect(await rollback(handle.db, owner, "product", "palli-karam-podi", "Trial over")).toEqual({ ok: true, revision: null });
    expect(await secondDevice()).toBeNull();
    expect(await sitemapEntries(handle.db)).toEqual({ categories: [], categorySlugs: [], slugs: [] });
    expect(await rollback(handle.db, owner, "product", "palli-karam-podi", "again")).toMatchObject({ code: "nothing_published" });
    const lotCount = await handle.db.select({ n: sql<number>`count(*)::int` }).from(lots);
    expect(lotCount[0].n).toBe(1);
  });

  it("keeps trial pickles unpublished throughout", async () => {
    expect(await secondDevice("mango-mustard")).toBeNull();
    expect(await secondDevice("lemon-chilli")).toBeNull();
  });

  it("audits every draft, publication and rollback", async () => {
    const actions = (await handle.db.select({ action: auditEvents.action }).from(auditEvents)).map((row) => row.action);
    for (const action of [
      "catalogue.imported",
      "price.drafted",
      "product.drafted",
      "price.published",
      "product.published",
      "price.rolled_back",
      "product.rolled_back",
    ]) {
      expect(actions).toContain(action);
    }
  });
});

describe("owner label basics (Dec 2026)", () => {
  it("seeds podis with 6 months shelf life, the storage line and the owner's ingredients", async () => {
    const { firstBatchRows } = await import("@/lib/catalogue-seed");
    const rows = firstBatchRows();
    const podis = rows.filter((row) => row.category === "podi");
    expect(podis).toHaveLength(12);
    for (const row of podis) {
      expect(row).toMatchObject({ shelfLifeDays: PODI_SHELF_LIFE_DAYS, storage: PODI_STORAGE });
      // Owner: groundnut oil in every podi (so peanuts are declared), no hing, no preservatives.
      expect(row.ingredients).toContain("groundnut oil");
      expect(row.ingredients).not.toMatch(/asafoetida|hing|preservative/i);
      expect(row.allergens).toContain("peanuts");
    }
    expect(podis.find((row) => row.sku === "KF-NUVVULA-100")?.allergens).toContain("sesame");
    for (const row of rows.filter((item) => item.category === "pickle")) expect(row.shelfLifeDays).toBeNull();
    expect(PODI_SHELF_LIFE_DAYS).toBe(180);
    expect(shelfLifeText(180)).toBe("6 months");
    expect(shelfLifeText(30)).toBe("1 month");
    expect(shelfLifeText(45)).toBe("45 days");
  });

  it("still refuses to publish a product with no ingredients or storage instructions", async () => {
    const imported = await importCatalogue(
      handle.db,
      owner,
      [{ sku: "KF-TESTNOSTORE-100", slug: "test-no-storage-podi", name: "TEST No Storage Podi", category: "podi", weightGrams: 100 }],
      { dryRun: false },
    );
    expect(imported).toMatchObject({ ok: true, created: 1 });
    const result = await publishProduct(handle.db, owner, "test-no-storage-podi", 1);
    expect(result).toMatchObject({ ok: false, code: "not_ready" });
    if (!result.ok) expect((result.details as { missing: string[] }).missing).toEqual(expect.arrayContaining(["Ingredients", "Storage instructions"]));
  });
});
