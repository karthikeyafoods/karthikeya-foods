/**
 * Phase 3: editable categories, the new product and pack fields, duplicate,
 * bulk changes, CSV export, settings and the margin calculator. Prices here
 * are TEST values, not the owner's.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createStaff } from "@/lib/auth/staff";
import {
  addPack,
  bulkUpdateProducts,
  catalogueExportRows,
  duplicateProduct,
  getSetting,
  listCategories,
  packByCode,
  saveCategory,
  savePackDetails,
  saveProductSettings,
  saveSetting,
} from "@/lib/catalogue-admin";
import {
  draftPrice,
  draftProduct,
  getPublicCategory,
  getPublicProduct,
  importCatalogue,
  listPublicCatalogue,
  publishPrice,
  publishProduct,
  staffCatalogue,
  type Actor,
} from "@/lib/catalogue-store";
import { csvCell, csvRecords, parseCsv, toCsv } from "@/lib/csv";
import { auditEvents } from "@/lib/db/schema";
import { calculateMargins, markupBp, marginBp, retailerPriceFromMrp } from "@/lib/margin";
import { freshDb } from "./helpers";

let handle: Awaited<ReturnType<typeof freshDb>>;
let owner: Actor;
let marketing: Actor;
let finance: Actor;
const PW = "a-long-test-password";

beforeAll(async () => {
  handle = await freshDb();
  owner = await createStaff(handle.db, { email: "o@kf.test", name: "Owner", role: "owner", password: PW }, null);
  marketing = await createStaff(handle.db, { email: "m@kf.test", name: "Marketing", role: "marketing", password: PW }, null);
  finance = await createStaff(handle.db, { email: "f@kf.test", name: "Finance", role: "finance", password: PW }, null);
});
afterAll(() => handle.close());

/** Draft and publish a TEST product so customer views can be checked. */
async function goLive(slug: string, sku: string, content: Record<string, unknown> = {}) {
  const row = (await staffCatalogue(handle.db, true)).find((item) => item.slug === slug)!;
  const text = await draftProduct(handle.db, owner, slug, {
    baseRevision: row.latestRevision,
    content: { ingredients: "TEST ingredients", storage: "TEST storage", vegType: "veg", ...content },
  });
  if (!text.ok) throw new Error(text.message);
  const price = await draftPrice(handle.db, owner, sku, {
    baseRevision: row.packs.find((pack) => pack.sku === sku)?.latestPrice?.revision ?? null,
    mrpPaise: 10_000,
    sellingPricePaise: 9_500,
    tradeRatePaise: 7_500,
    distributorRatePaise: 7_000,
    minimumPricePaise: 9_000,
  });
  if (!price.ok) throw new Error(price.message);
  for (const result of [await publishPrice(handle.db, owner, sku, price.revision), await publishProduct(handle.db, owner, slug, text.revision)]) {
    if (!result.ok) throw new Error(result.message);
  }
}

describe("categories", () => {
  it("starts with Podis, Pickles, Masalas and Combo Packs, keeping the old shop addresses", async () => {
    const rows = await listCategories(handle.db);
    expect(rows.map((row) => [row.code, row.slug, row.name])).toEqual([
      ["podi", "podis", "Podis"],
      ["pickle", "pickles", "Pickles"],
      ["masala", "masalas", "Masalas"],
      ["combo", "combo-packs", "Combo Packs"],
    ]);
    // No invented customer text for the new ones.
    expect(rows.find((row) => row.code === "masala")?.description).toBeNull();
    expect(await getSetting(handle.db, "retailer_margin_bp")).toBe(2500);
  });

  it("adds subcategories, refuses loops, duplicates and closing a parent with open children", async () => {
    expect(await saveCategory(handle.db, marketing, { code: "test_sweet", slug: "test-sweet-pickles", name: "TEST Sweet Pickles", parentCode: "pickle" }, { create: true })).toEqual({ ok: true, code: "test_sweet" });
    expect(await saveCategory(handle.db, marketing, { code: "test_sweet", slug: "other", name: "Again" }, { create: true })).toMatchObject({ ok: false, code: "duplicate_code" });
    expect(await saveCategory(handle.db, marketing, { code: "test_x", slug: "podis", name: "Clash" }, { create: true })).toMatchObject({ ok: false, code: "duplicate_code" });
    expect(await saveCategory(handle.db, marketing, { code: "pickle", parentCode: "test_sweet" }, { create: false })).toMatchObject({ ok: false, code: "invalid_fields" });
    expect(await saveCategory(handle.db, marketing, { code: "pickle", active: false }, { create: false })).toMatchObject({ ok: false, code: "has_subcategories" });
    expect(await saveCategory(handle.db, marketing, { code: "BAD CODE", slug: "x", name: "x" }, { create: true })).toMatchObject({ ok: false, code: "invalid_fields" });
    expect((await getPublicCategory(handle.db, "pickles"))?.codes).toEqual(["pickle", "test_sweet"]);
    const logged = await handle.db.select().from(auditEvents).where(eq(auditEvents.action, "category.created"));
    expect(logged.map((row) => row.entityId)).toContain("test_sweet");
  });
});

describe("products in any category", () => {
  it("imports into a new category and refuses unknown categories and reused barcodes as a whole", async () => {
    const bad = await importCatalogue(
      handle.db,
      owner,
      [
        { sku: "KF-TESTMAS-100", slug: "test-masala", name: "TEST Masala", category: "masala", weightGrams: 100, barcode: "TEST0001" },
        { sku: "KF-TESTX-100", slug: "test-x", name: "TEST X", category: "nonsense", weightGrams: 100 },
        { sku: "KF-TESTY-100", slug: "test-y", name: "TEST Y", category: "masala", weightGrams: 100, barcode: "TEST0001" },
      ],
      { dryRun: false },
    );
    expect(bad).toMatchObject({ ok: true, dryRun: true, created: 0 });
    if (bad.ok) {
      expect(bad.results[1]).toMatchObject({ ok: false, reason: expect.stringMatching(/Unknown or closed category/) });
      expect(bad.results[2]).toMatchObject({ ok: false, reason: expect.stringMatching(/barcode/) });
    }
    const good = await importCatalogue(
      handle.db,
      owner,
      [
        { sku: "KF-TESTMAS-100", slug: "test-masala", name: "TEST Masala", nameTe: "TEST మసాలా", category: "masala", weightGrams: 100, barcode: "TEST0001" },
        { sku: "KF-TESTSWT-200", slug: "test-sweet", name: "TEST Sweet Pickle", category: "test_sweet", weightGrams: 200 },
      ],
      { dryRun: false },
    );
    expect(good).toMatchObject({ ok: true, created: 2 });
    const rows = await staffCatalogue(handle.db, true);
    expect(rows.find((row) => row.slug === "test-masala")).toMatchObject({ category: "masala", publishState: "draft" });
  });

  it("validates the new text fields", async () => {
    const row = (await staffCatalogue(handle.db, true)).find((item) => item.slug === "test-masala")!;
    const draft = (content: Record<string, unknown>) => draftProduct(handle.db, marketing, "test-masala", { baseRevision: row.latestRevision, content });
    expect(await draft({ vegType: "maybe" })).toMatchObject({ ok: false, code: "invalid_fields", message: expect.stringMatching(/veg or non_veg/) });
    expect(await draft({ shelfLifeDays: 0 })).toMatchObject({ ok: false, code: "invalid_fields" });
    expect(await draft({ nutrition: [{ label: "Energy" }] })).toMatchObject({ ok: false, code: "invalid_fields" });
    expect(await draft({ images: ["javascript:alert(1)"] })).toMatchObject({ ok: false, code: "invalid_fields" });
  });

  it("shows customers Telugu text, the veg mark and photos, but never private prices", async () => {
    await goLive("test-masala", "KF-TESTMAS-100", {
      ingredientsTe: "TEST పదార్థాలు",
      shelfLifeDays: 180,
      nutrition: [{ label: "TEST Energy", value: "TEST 400 kcal" }],
      images: ["https://cdn.example.test/test-masala.jpg"],
    });
    const product = await getPublicProduct(handle.db, "test-masala");
    expect(product).toMatchObject({
      category: "masala",
      categorySlug: "masalas",
      categoryName: "Masalas",
      nameTe: "TEST మసాలా",
      ingredientsTe: "TEST పదార్థాలు",
      vegType: "veg",
      shelfLifeDays: 180,
      images: ["https://cdn.example.test/test-masala.jpg"],
    });
    const json = JSON.stringify([product, await listPublicCatalogue(handle.db)]);
    for (const secret of ["tradeRate", "distributor", "minimumPrice", "7500", "7000", "9000", "labelImages", "barcode", "cost"]) {
      expect(json).not.toContain(secret);
    }
  });

  it("lists a subcategory's products under its parent", async () => {
    await goLive("test-sweet", "KF-TESTSWT-200");
    const pickles = await listPublicCatalogue(handle.db, { category: "pickles" });
    expect(pickles.products.map((item) => item.slug)).toContain("test-sweet");
    expect(pickles.categories.find((item) => item.code === "pickle")).toMatchObject({ slug: "pickles", count: 1, codes: ["pickle", "test_sweet"] });
  });

  it("hides a product or pack that is not sold online, and products in a closed category", async () => {
    await addPack(handle.db, marketing, "test-masala", { sku: "KF-TESTMAS-500", weightGrams: 500, barcode: "TEST0002" });
    expect((await getPublicProduct(handle.db, "test-masala"))?.variants.map((item) => item.sku)).toEqual(["KF-TESTMAS-100", "KF-TESTMAS-500"]);
    expect(await savePackDetails(handle.db, marketing, "KF-TESTMAS-500", { availableOnline: false })).toEqual({ ok: true });
    expect((await getPublicProduct(handle.db, "test-masala"))?.variants.map((item) => item.sku)).toEqual(["KF-TESTMAS-100"]);

    expect(await saveProductSettings(handle.db, marketing, "test-masala", { availableOnline: false })).toEqual({ ok: true });
    expect(await getPublicProduct(handle.db, "test-masala")).toBeNull();
    expect(await saveProductSettings(handle.db, marketing, "test-masala", { availableOnline: true })).toEqual({ ok: true });

    expect(await saveCategory(handle.db, marketing, { code: "masala", active: false }, { create: false })).toMatchObject({ ok: true });
    expect(await getPublicProduct(handle.db, "test-masala")).toBeNull();
    expect(await getPublicCategory(handle.db, "masalas")).toBeNull();
    expect(await saveCategory(handle.db, marketing, { code: "masala", active: true }, { create: false })).toMatchObject({ ok: true });
    expect(await getPublicProduct(handle.db, "test-masala")).not.toBeNull();
  });
});

describe("packs, barcodes and copies", () => {
  it("keeps SKUs and barcodes unique and finds a pack by either", async () => {
    expect(await addPack(handle.db, marketing, "test-masala", { sku: "KF-TESTMAS-100", weightGrams: 100 })).toMatchObject({ ok: false, code: "duplicate_sku" });
    expect(await addPack(handle.db, marketing, "test-masala", { sku: "KF-TESTMAS-250", weightGrams: 250, barcode: "TEST0001" })).toMatchObject({ ok: false, code: "duplicate_sku" });
    expect(await addPack(handle.db, marketing, "test-masala", { sku: "KF-TESTMAS-750", weightGrams: 750, label: "TEST family pack" })).toEqual({ ok: true, sku: "KF-TESTMAS-750" });
    expect(await savePackDetails(handle.db, marketing, "KF-TESTMAS-750", { barcode: "TEST0002" })).toMatchObject({ ok: false, code: "duplicate_sku" });
    expect((await packByCode(handle.db, "TEST0002"))?.sku).toBe("KF-TESTMAS-500");
    expect((await packByCode(handle.db, "kf-testmas-750"))?.sku).toBe("KF-TESTMAS-750");
    expect(await packByCode(handle.db, "NOPE-0000")).toBeNull();
  });

  it("only publishers archive packs", async () => {
    expect(await savePackDetails(handle.db, marketing, "KF-TESTMAS-750", { archived: true })).toMatchObject({ ok: false, code: "forbidden" });
    expect(await savePackDetails(handle.db, owner, "KF-TESTMAS-750", { archived: true })).toEqual({ ok: true });
  });

  it("duplicates a product as an unpublished draft with new SKUs, no barcodes and draft prices", async () => {
    const copy = await duplicateProduct(handle.db, marketing, "test-masala", { slug: "test-masala-copy", name: "TEST Masala Copy" });
    expect(copy).toMatchObject({ ok: true, slug: "test-masala-copy" });
    if (!copy.ok) return;
    expect(copy.skus).toContain("KF-TESTMAS-100-COPY");
    const row = (await staffCatalogue(handle.db, true)).find((item) => item.slug === "test-masala-copy")!;
    expect(row).toMatchObject({ publishState: "draft", publishedRevision: null, name: "TEST Masala Copy", category: "masala" });
    expect(await getPublicProduct(handle.db, "test-masala-copy")).toBeNull();
    expect((await packByCode(handle.db, "TEST0001"))?.sku).toBe("KF-TESTMAS-100");
    expect(await duplicateProduct(handle.db, marketing, "test-masala", { slug: "test-masala-copy", name: "Again" })).toMatchObject({ ok: false });
  });
});

describe("bulk changes, export and settings", () => {
  it("bulk-features products; archiving needs the publish permission", async () => {
    expect(await bulkUpdateProducts(handle.db, marketing, { slugs: ["test-masala", "test-sweet"], changes: { featured: true } })).toEqual({ ok: true, updated: 2 });
    const featured = (await listPublicCatalogue(handle.db)).products.filter((item) => item.featured).map((item) => item.slug);
    expect(featured.sort()).toEqual(["test-masala", "test-sweet"]);
    expect(await bulkUpdateProducts(handle.db, marketing, { slugs: ["test-masala-copy"], changes: { archive: true } })).toMatchObject({ ok: false, code: "forbidden" });
    expect(await bulkUpdateProducts(handle.db, marketing, { slugs: ["nope"], changes: { featured: true } })).toMatchObject({ ok: false, code: "not_found" });
    expect(await bulkUpdateProducts(handle.db, marketing, { slugs: ["test-masala"], changes: { publishState: "published" } })).toMatchObject({ ok: false, code: "invalid_fields" });
  });

  it("exports private prices and costs only to people allowed to see them", async () => {
    const plain = await catalogueExportRows(handle.db, { privatePrices: false, costs: false });
    const masala = plain.find((row) => row.sku === "KF-TESTMAS-100")!;
    expect(masala).toMatchObject({ mrpPaise: 10_000, sellingPricePaise: 9_500, barcode: "TEST0001", category: "masala" });
    expect(Object.keys(masala)).not.toContain("retailerPricePaise");
    expect(Object.keys(masala)).not.toContain("unitCostPaise");
    const full = await catalogueExportRows(handle.db, { privatePrices: true, costs: true });
    expect(full.find((row) => row.sku === "KF-TESTMAS-100")).toMatchObject({ retailerPricePaise: 7_500, distributorPricePaise: 7_000, minimumPricePaise: 9_000, unitCostPaise: null });
  });

  it("changes the retailer margin within limits, with an audit record", async () => {
    expect(await saveSetting(handle.db, finance, "retailer_margin_bp", 9_500)).toMatchObject({ ok: false, code: "invalid_fields" });
    expect(await saveSetting(handle.db, finance, "nonsense", 1)).toMatchObject({ ok: false, code: "invalid_fields" });
    expect(await saveSetting(handle.db, owner, "retailer_margin_bp", 3_000)).toEqual({ ok: true });
    expect(await getSetting(handle.db, "retailer_margin_bp")).toBe(3_000);
    const [logged] = await handle.db.select().from(auditEvents).where(eq(auditEvents.action, "setting.changed"));
    expect(logged).toMatchObject({ entityId: "retailer_margin_bp", before: { value: 2500 }, after: { value: 3000 } });
  });

  it("refuses a minimum price above the selling price", async () => {
    const row = (await staffCatalogue(handle.db, true)).find((item) => item.slug === "test-sweet")!;
    expect(await draftPrice(handle.db, finance, "KF-TESTSWT-200", { baseRevision: row.packs[0].latestPrice!.revision, minimumPricePaise: 9_600 })).toMatchObject({
      ok: false,
      code: "invalid_price",
    });
  });
});

describe("margin is not markup", () => {
  it("25% retailer margin on a ₹100 MRP is ₹75 to the retailer, a 33.3% markup", () => {
    expect(retailerPriceFromMrp(10_000, 2_500)).toBe(7_500);
    expect(marginBp(10_000, 7_500)).toBe(2_500);
    expect(markupBp(10_000, 7_500)).toBe(3_333);
  });

  it("works out profit after GST and flags a missing cost instead of guessing", () => {
    const missing = calculateMargins({ mrpPaise: 10_500, retailerMarginBp: 2_500, gstBp: 500, unitCostPaise: null });
    expect(missing).toMatchObject({ retailerPricePaise: 7_875, direct: null, wholesale: null, incomplete: ["Unit cost"] });
    const full = calculateMargins({ mrpPaise: 10_500, retailerMarginBp: 2_500, gstBp: 500, unitCostPaise: 5_000 });
    // ₹105 incl. 5% GST is ₹100 before GST; ₹50 cost leaves ₹50: 50% margin, 100% markup.
    expect(full.direct).toEqual({ netPaise: 10_000, profitPaise: 5_000, marginBp: 5_000, markupBp: 10_000 });
    expect(full.wholesale).toEqual({ netPaise: 7_500, profitPaise: 2_500, marginBp: 3_333, markupBp: 5_000 });
    expect(full.incomplete).toEqual([]);
  });
});

describe("CSV", () => {
  it("stops spreadsheet formulas and round-trips quoted cells", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+91 98765")).toBe("'+91 98765");
    expect(csvCell(-500)).toBe("-500");
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    const text = toCsv(["name", "note"], [{ name: "TEST, Podi", note: 'line "one"\nline two' }]);
    expect(parseCsv(text)).toEqual([["name", "note"], ["TEST, Podi", 'line "one"\nline two']]);
    expect(csvRecords("﻿sku,name\r\nKF-1, A \r\n\r\n")).toEqual([{ sku: "KF-1", name: "A" }]);
  });
});
