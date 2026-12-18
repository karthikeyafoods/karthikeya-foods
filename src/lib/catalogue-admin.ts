/**
 * Catalogue administration: categories, product and pack settings, new packs,
 * duplicating, bulk changes, the full CSV export and business settings.
 *
 * Text and prices still go through numbered drafts and owner publication
 * (catalogue-store.ts). Nothing here publishes; duplicates and new packs start
 * as drafts. Private prices and costs appear only when the caller may see them.
 */
import { asc, desc, eq, inArray } from "drizzle-orm";
import { audit } from "./audit";
import { categoryCodeOf, type Actor, type Failure } from "./catalogue-store";
import type { Db } from "./db";
import { appSettings, categories, costVersions, priceRevisions, productRevisions, products, variants } from "./db/schema";
import { can } from "./roles";
import { fail, isUniqueViolation } from "./store/common";

const CODE_RE = /^[a-z][a-z0-9_]{1,30}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKU_RE = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
const BARCODE_RE = /^[0-9A-Za-z-]{4,32}$/;
const LEGACY = ["podi", "pickle"] as const;
const legacy = (code: string) => ((LEGACY as readonly string[]).includes(code) ? (code as (typeof LEGACY)[number]) : null);

const text = (value: unknown, max = 500): string | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string" || value.length > max) throw new TypeError();
  return value.trim() || null;
};

// ---------------------------------------------------------------- categories

export type StaffCategory = typeof categories.$inferSelect & { productCount: number };

/** Every category, open and closed, with how many products use it. */
export async function listCategories(db: Pick<Db, "select">): Promise<StaffCategory[]> {
  const rows = await db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name));
  const used = await db.select({ categoryCode: products.categoryCode, category: products.category }).from(products);
  return rows.map((row) => ({ ...row, productCount: used.filter((item) => categoryCodeOf(item) === row.code).length }));
}

/**
 * Create (`create: true`) or change a category. A category cannot become its
 * own ancestor, and cannot be closed while it has open subcategories.
 */
export async function saveCategory(
  db: Db,
  actor: Actor,
  input: Record<string, unknown>,
  options: { create: boolean },
): Promise<{ ok: true; code: string } | Failure> {
  const code = typeof input.code === "string" ? input.code.trim().toLowerCase() : "";
  if (!CODE_RE.test(code)) return fail(400, "invalid_fields", "Code is 2–31 lower-case letters, digits or _, starting with a letter (e.g. sweets).");
  const all = await db.select().from(categories);
  const current = all.find((row) => row.code === code) ?? null;
  if (options.create && current) return fail(409, "duplicate_code", "A category already uses that code.");
  if (!options.create && !current) return fail(404, "not_found", "No category with that code.");

  let next: Partial<typeof categories.$inferInsert>;
  try {
    const slug = text(input.slug, 60);
    const name = text(input.name, 80);
    next = {
      ...(slug !== undefined ? { slug: slug ?? "" } : {}),
      ...(name !== undefined ? { name: name ?? "" } : {}),
      ...(input.nameTe !== undefined ? { nameTe: text(input.nameTe, 80) } : {}),
      ...(input.description !== undefined ? { description: text(input.description, 500) } : {}),
    };
  } catch {
    return fail(400, "invalid_fields", "Names and description must be text.");
  }
  if (options.create && (!next.slug || !next.name)) return fail(400, "invalid_fields", "Give the category a name and a web address (slug).");
  if (next.slug !== undefined && !SLUG_RE.test(next.slug)) return fail(400, "invalid_fields", "Web address is lower-case words joined by hyphens, e.g. sweet-pickles.");
  if (next.name !== undefined && !next.name) return fail(400, "invalid_fields", "Name cannot be blank.");
  if (next.slug && all.some((row) => row.slug === next.slug && row.code !== code)) return fail(409, "duplicate_code", "Another category already uses that web address.");

  if (input.parentCode !== undefined) {
    const parent = input.parentCode === null || input.parentCode === "" ? null : String(input.parentCode);
    if (parent !== null) {
      if (!all.some((row) => row.code === parent)) return fail(400, "invalid_fields", "That parent category does not exist.");
      // Walk up from the parent; meeting this category again would make a loop.
      for (let at: string | null = parent, steps = 0; at; steps++) {
        if (at === code || steps > 50) return fail(400, "invalid_fields", "A category cannot sit inside itself or its own subcategory.");
        at = all.find((row) => row.code === at)?.parentCode ?? null;
      }
    }
    next.parentCode = parent;
  }
  if (input.sortOrder !== undefined) {
    if (!Number.isInteger(input.sortOrder) || (input.sortOrder as number) < 0 || (input.sortOrder as number) > 10_000) {
      return fail(400, "invalid_fields", "Order is a whole number from 0 to 10000.");
    }
    next.sortOrder = input.sortOrder as number;
  }
  if (input.active !== undefined) {
    if (typeof input.active !== "boolean") return fail(400, "invalid_fields", "Open must be true or false.");
    if (!input.active && all.some((row) => row.parentCode === code && row.active)) {
      return fail(409, "has_subcategories", "Close or move its subcategories first.");
    }
    next.active = input.active;
  }
  if (!options.create && Object.keys(next).length === 0) return fail(400, "invalid_fields", "Nothing to change.");

  try {
    await db.transaction(async (tx) => {
      if (options.create) {
        await tx.insert(categories).values({ code, slug: next.slug!, name: next.name!, ...next, createdBy: actor.id });
      } else {
        await tx.update(categories).set({ ...next, updatedAt: new Date() }).where(eq(categories.code, code));
      }
      await audit(tx, {
        actor,
        action: options.create ? "category.created" : "category.changed",
        entityType: "category",
        entityId: code,
        before: current,
        after: next,
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "duplicate_code", "Another category already uses that code or web address.");
    throw error;
  }
  return { ok: true, code };
}

// ---------------------------------------------------------------- products

const PRODUCT_FLAGS = ["featured", "bestseller", "availableOnline", "availableInStore"] as const;

async function categoryOpen(db: Pick<Db, "select">, code: string) {
  const [row] = await db.select().from(categories).where(eq(categories.code, code)).limit(1);
  return row?.active ? row : null;
}

/** Category, featured / bestseller, and where the product is sold. Applies at once (not a customer-text change). */
export async function saveProductSettings(
  db: Db,
  actor: Actor,
  slug: string,
  input: Record<string, unknown>,
): Promise<{ ok: true } | Failure> {
  const [product] = await db.select().from(products).where(eq(products.slug, slug)).limit(1);
  if (!product) return fail(404, "not_found", "No product with that slug.");
  const next: Partial<typeof products.$inferInsert> = {};
  if (input.categoryCode !== undefined) {
    const code = String(input.categoryCode);
    if (!(await categoryOpen(db, code))) return fail(400, "invalid_fields", "Choose an open category.");
    next.categoryCode = code;
    next.category = legacy(code);
  }
  for (const flag of PRODUCT_FLAGS) {
    if (input[flag] === undefined) continue;
    if (typeof input[flag] !== "boolean") return fail(400, "invalid_fields", `${flag} must be true or false.`);
    next[flag] = input[flag] as boolean;
  }
  if (Object.keys(next).length === 0) return fail(400, "invalid_fields", "Nothing to change.");
  await db.transaction(async (tx) => {
    await tx.update(products).set(next).where(eq(products.id, product.id));
    await audit(tx, {
      actor,
      action: "product.settings_changed",
      entityType: "product",
      entityId: slug,
      before: { categoryCode: categoryCodeOf(product), ...Object.fromEntries(PRODUCT_FLAGS.map((flag) => [flag, product[flag]])) },
      after: next,
    });
  });
  return { ok: true };
}

/**
 * Apply the same setting to many products at once. Archiving needs the
 * publish permission and leaves order history alone.
 */
export async function bulkUpdateProducts(
  db: Db,
  actor: Actor,
  input: { slugs?: unknown; changes?: unknown },
): Promise<{ ok: true; updated: number } | Failure> {
  const slugs = Array.isArray(input.slugs) ? [...new Set(input.slugs.filter((slug): slug is string => typeof slug === "string"))] : [];
  if (slugs.length === 0 || slugs.length > 500) return fail(400, "invalid_fields", "Choose between 1 and 500 products.");
  const changes = (input.changes && typeof input.changes === "object" ? input.changes : {}) as Record<string, unknown>;
  const allowed = new Set<string>([...PRODUCT_FLAGS, "categoryCode", "archive"]);
  if (Object.keys(changes).length === 0 || Object.keys(changes).some((key) => !allowed.has(key))) {
    return fail(400, "invalid_fields", `Changes may include ${[...allowed].join(", ")}.`);
  }
  if (changes.archive !== undefined && changes.archive !== true) return fail(400, "invalid_fields", "archive must be true.");
  if (changes.archive && !can(actor, "catalogue.publish")) return fail(403, "forbidden", "Only people who publish products can archive them.");
  const rows = await db.select().from(products).where(inArray(products.slug, slugs));
  if (rows.length !== slugs.length) {
    const missing = slugs.filter((slug) => !rows.some((row) => row.slug === slug));
    return fail(404, "not_found", `Not found: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}`);
  }
  const next: Partial<typeof products.$inferInsert> = {};
  if (changes.categoryCode !== undefined) {
    const code = String(changes.categoryCode);
    if (!(await categoryOpen(db, code))) return fail(400, "invalid_fields", "Choose an open category.");
    next.categoryCode = code;
    next.category = legacy(code);
  }
  for (const flag of PRODUCT_FLAGS) {
    if (changes[flag] === undefined) continue;
    if (typeof changes[flag] !== "boolean") return fail(400, "invalid_fields", `${flag} must be true or false.`);
    next[flag] = changes[flag] as boolean;
  }
  if (changes.archive) next.publishState = "archived";
  await db.transaction(async (tx) => {
    await tx.update(products).set(next).where(inArray(products.slug, slugs));
    await audit(tx, { actor, action: "product.bulk_changed", entityType: "catalogue", after: { slugs, changes: next } });
  });
  return { ok: true, updated: rows.length };
}

/**
 * Copy a product as a new draft: its newest text (with the new name), its
 * packs with new SKUs, and each pack's newest price as a draft. Barcodes,
 * stock, costs and publication are not copied.
 */
export async function duplicateProduct(
  db: Db,
  actor: Actor,
  sourceSlug: string,
  input: { slug?: unknown; name?: unknown; skus?: unknown },
): Promise<{ ok: true; slug: string; skus: string[] } | Failure> {
  const [source] = await db.select().from(products).where(eq(products.slug, sourceSlug)).limit(1);
  if (!source) return fail(404, "not_found", "No product with that slug.");
  const slug = typeof input.slug === "string" ? input.slug.trim() : "";
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!SLUG_RE.test(slug)) return fail(400, "invalid_fields", "Web address is lower-case words joined by hyphens.");
  if (!name) return fail(400, "invalid_fields", "Give the copy a name.");
  const [text] = await db
    .select()
    .from(productRevisions)
    .where(eq(productRevisions.productId, source.id))
    .orderBy(desc(productRevisions.revision))
    .limit(1);
  if (!text) return fail(409, "no_revision", "This product has no text to copy.");
  const packs = await db.select().from(variants).where(eq(variants.productId, source.id)).orderBy(asc(variants.weightGrams));
  const given = (input.skus && typeof input.skus === "object" ? input.skus : {}) as Record<string, unknown>;
  const taken = new Set((await db.select({ sku: variants.sku }).from(variants)).map((row) => row.sku));
  const mapping: Array<{ from: (typeof packs)[number]; sku: string }> = [];
  for (const pack of packs) {
    let sku = typeof given[pack.sku] === "string" ? (given[pack.sku] as string).trim().toUpperCase() : `${pack.sku}-COPY`;
    if (typeof given[pack.sku] !== "string") for (let n = 2; taken.has(sku); n++) sku = `${pack.sku}-COPY${n}`;
    if (!SKU_RE.test(sku)) return fail(400, "invalid_fields", `New SKU for ${pack.sku} must be capital letters, digits and hyphens.`);
    if (taken.has(sku)) return fail(409, "duplicate_sku", `${sku} is already used.`);
    taken.add(sku);
    mapping.push({ from: pack, sku });
  }
  try {
    await db.transaction(async (tx) => {
      const [copy] = await tx
        .insert(products)
        .values({
          slug,
          category: source.category,
          categoryCode: source.categoryCode,
          availableOnline: source.availableOnline,
          availableInStore: source.availableInStore,
        })
        .returning({ id: products.id });
      // Copy every text field; the new row gets its own product, revision 1, author and no approval.
      await tx.insert(productRevisions).values({ ...text, productId: copy.id, revision: 1, name, createdBy: actor.id, approvedBy: null, createdAt: new Date() });
      for (const { from, sku } of mapping) {
        const [pack] = await tx
          .insert(variants)
          .values({
            productId: copy.id,
            sku,
            weightGrams: from.weightGrams,
            label: from.label,
            taxRateBasisPoints: from.taxRateBasisPoints,
            hsnCode: from.hsnCode,
            deliveryRules: from.deliveryRules,
            availableOnline: from.availableOnline,
            availableInStore: from.availableInStore,
            minStockAlert: from.minStockAlert,
          })
          .returning({ id: variants.id });
        const [price] = await tx
          .select()
          .from(priceRevisions)
          .where(eq(priceRevisions.variantId, from.id))
          .orderBy(desc(priceRevisions.revision))
          .limit(1);
        if (price) {
          await tx.insert(priceRevisions).values({
            variantId: pack.id,
            revision: 1,
            mrpPaise: price.mrpPaise,
            sellingPricePaise: price.sellingPricePaise,
            tradeRatePaise: price.tradeRatePaise,
            distributorRatePaise: price.distributorRatePaise,
            minimumPricePaise: price.minimumPricePaise,
            note: `Copied from ${from.sku}`,
            createdBy: actor.id,
          });
        }
      }
      await audit(tx, {
        actor,
        action: "product.duplicated",
        entityType: "product",
        entityId: slug,
        after: { from: sourceSlug, skus: mapping.map((item) => ({ from: item.from.sku, to: item.sku })) },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "duplicate_code", "That web address or SKU is already used.");
    throw error;
  }
  return { ok: true, slug, skus: mapping.map((item) => item.sku) };
}

// ---------------------------------------------------------------- packs

/** Add a pack size (50 g, 100 g, … or a custom size) to a product. It starts as a draft with no price. */
export async function addPack(
  db: Db,
  actor: Actor,
  slug: string,
  input: { sku?: unknown; weightGrams?: unknown; label?: unknown; barcode?: unknown },
): Promise<{ ok: true; sku: string } | Failure> {
  const [product] = await db.select().from(products).where(eq(products.slug, slug)).limit(1);
  if (!product) return fail(404, "not_found", "No product with that slug.");
  const sku = typeof input.sku === "string" ? input.sku.trim().toUpperCase() : "";
  if (!SKU_RE.test(sku)) return fail(400, "invalid_fields", "SKU must be capital letters, digits and hyphens, e.g. KF-PALLI-250.");
  if (!Number.isInteger(input.weightGrams) || (input.weightGrams as number) <= 0 || (input.weightGrams as number) > 100_000) {
    return fail(400, "invalid_fields", "Net weight must be whole grams.");
  }
  let label: string | null | undefined;
  try {
    label = text(input.label, 40);
  } catch {
    return fail(400, "invalid_fields", "Label must be text.");
  }
  const barcode = typeof input.barcode === "string" && input.barcode.trim() ? input.barcode.trim() : null;
  if (barcode && !BARCODE_RE.test(barcode)) return fail(400, "invalid_fields", "Barcode must be 4 to 32 letters, digits or hyphens.");
  try {
    await db.transaction(async (tx) => {
      await tx.insert(variants).values({ productId: product.id, sku, weightGrams: input.weightGrams as number, label: label ?? null, barcode });
      await audit(tx, { actor, action: "pack.created", entityType: "variant", entityId: sku, after: { product: slug, weightGrams: input.weightGrams, label, barcode } });
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "duplicate_sku", "That SKU or barcode is already used.");
    throw error;
  }
  return { ok: true, sku };
}

/** Barcode, size label, where the pack is sold, its stock alert level and draft/archived state. */
export async function savePackDetails(
  db: Db,
  actor: Actor,
  sku: string,
  input: Record<string, unknown>,
): Promise<{ ok: true } | Failure> {
  const [pack] = await db.select().from(variants).where(eq(variants.sku, sku)).limit(1);
  if (!pack) return fail(404, "not_found", "No pack with that SKU.");
  const next: Partial<typeof variants.$inferInsert> = {};
  if (input.barcode !== undefined) {
    const barcode = input.barcode === null || input.barcode === "" ? null : String(input.barcode).trim();
    if (barcode && !BARCODE_RE.test(barcode)) return fail(400, "invalid_fields", "Barcode must be 4 to 32 letters, digits or hyphens.");
    next.barcode = barcode;
  }
  if (input.label !== undefined) {
    try {
      next.label = text(input.label, 40) ?? null;
    } catch {
      return fail(400, "invalid_fields", "Label must be text.");
    }
  }
  for (const flag of ["availableOnline", "availableInStore"] as const) {
    if (input[flag] === undefined) continue;
    if (typeof input[flag] !== "boolean") return fail(400, "invalid_fields", `${flag} must be true or false.`);
    next[flag] = input[flag] as boolean;
  }
  if (input.minStockAlert !== undefined) {
    if (input.minStockAlert !== null && (!Number.isInteger(input.minStockAlert) || (input.minStockAlert as number) < 0)) {
      return fail(400, "invalid_fields", "Stock alert is a whole number of packs.");
    }
    next.minStockAlert = input.minStockAlert as number | null;
  }
  if (input.archived !== undefined) {
    if (typeof input.archived !== "boolean") return fail(400, "invalid_fields", "archived must be true or false.");
    if (!can(actor, "catalogue.publish")) return fail(403, "forbidden", "Only people who publish products can archive packs.");
    next.publishState = input.archived ? "archived" : "draft";
  }
  if (Object.keys(next).length === 0) return fail(400, "invalid_fields", "Nothing to change.");
  try {
    await db.transaction(async (tx) => {
      await tx.update(variants).set(next).where(eq(variants.id, pack.id));
      await audit(tx, {
        actor,
        action: "pack.details_changed",
        entityType: "variant",
        entityId: sku,
        before: { barcode: pack.barcode, label: pack.label, availableOnline: pack.availableOnline, availableInStore: pack.availableInStore, minStockAlert: pack.minStockAlert, publishState: pack.publishState },
        after: next,
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "duplicate_sku", "Another pack already uses that barcode.");
    throw error;
  }
  return { ok: true };
}

/** Find a pack by barcode or SKU (for counters and scanners). Never returns private prices. */
export async function packByCode(db: Pick<Db, "select">, code: string) {
  const value = code.trim();
  if (!value) return null;
  if (BARCODE_RE.test(value)) {
    const [row] = await db
      .select({ id: variants.id, sku: variants.sku, barcode: variants.barcode, productId: variants.productId })
      .from(variants)
      .where(eq(variants.barcode, value))
      .limit(1);
    if (row) return row;
  }
  const [bySku] = await db
    .select({ id: variants.id, sku: variants.sku, barcode: variants.barcode, productId: variants.productId })
    .from(variants)
    .where(eq(variants.sku, value.toUpperCase()))
    .limit(1);
  return bySku ?? null;
}

// ---------------------------------------------------------------- settings

export const SETTINGS = {
  retailer_margin_bp: { label: "Default retailer margin on MRP (basis points; 2500 = 25%)", min: 0, max: 9000 },
} as const;
export type SettingKey = keyof typeof SETTINGS;

export async function getSetting(db: Pick<Db, "select">, key: SettingKey): Promise<number | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key)).limit(1);
  return typeof row?.value === "number" ? row.value : null;
}

export async function saveSetting(db: Db, actor: Actor, key: unknown, value: unknown): Promise<{ ok: true } | Failure> {
  if (typeof key !== "string" || !Object.hasOwn(SETTINGS, key)) return fail(400, "invalid_fields", "Unknown setting.");
  const rule = SETTINGS[key as SettingKey];
  if (!Number.isInteger(value) || (value as number) < rule.min || (value as number) > rule.max) {
    return fail(400, "invalid_fields", `${rule.label}: a whole number from ${rule.min} to ${rule.max}.`);
  }
  const before = await getSetting(db, key as SettingKey);
  await db.transaction(async (tx) => {
    await tx
      .insert(appSettings)
      .values({ key, value, updatedBy: actor.id })
      .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actor.id, updatedAt: new Date() } });
    await audit(tx, { actor, action: "setting.changed", entityType: "setting", entityId: key, before: { value: before }, after: { value } });
  });
  return { ok: true };
}

// ---------------------------------------------------------------- export

/**
 * One row per pack: the newest text and price (draft or live). Retailer,
 * distributor and minimum prices only with `privatePrices`; unit cost only
 * with `costs`.
 */
export async function catalogueExportRows(db: Db, access: { privatePrices: boolean; costs: boolean }) {
  const productRows = await db.select().from(products).orderBy(asc(products.categoryCode), asc(products.slug));
  const ids = productRows.map((row) => row.id);
  if (ids.length === 0) return [];
  const texts = await db.select().from(productRevisions).where(inArray(productRevisions.productId, ids));
  const packs = await db.select().from(variants).where(inArray(variants.productId, ids)).orderBy(asc(variants.weightGrams));
  const packIds = packs.map((row) => row.id);
  const prices = packIds.length ? await db.select().from(priceRevisions).where(inArray(priceRevisions.variantId, packIds)) : [];
  const costs = access.costs && packIds.length ? await db.select().from(costVersions).where(inArray(costVersions.variantId, packIds)) : [];
  const newest = <T extends { revision?: number; version?: number }>(rows: T[]) =>
    rows.sort((a, b) => (b.revision ?? b.version ?? 0) - (a.revision ?? a.version ?? 0))[0] ?? null;
  return productRows.flatMap((product) => {
    const t = newest(texts.filter((row) => row.productId === product.id));
    return packs
      .filter((pack) => pack.productId === product.id)
      .map((pack) => {
        const price = newest(prices.filter((row) => row.variantId === pack.id));
        const cost = newest(costs.filter((row) => row.variantId === pack.id));
        return {
          slug: product.slug,
          category: categoryCodeOf(product),
          name: t?.name ?? "",
          nameTe: t?.nameTe ?? "",
          vegType: t?.vegType ?? "",
          productState: product.publishState,
          featured: product.featured,
          bestseller: product.bestseller,
          availableOnline: product.availableOnline && pack.availableOnline,
          availableInStore: product.availableInStore && pack.availableInStore,
          sku: pack.sku,
          barcode: pack.barcode ?? "",
          weightGrams: pack.weightGrams,
          label: pack.label ?? "",
          hsnCode: pack.hsnCode ?? "",
          gstBp: pack.taxRateBasisPoints,
          priceRevision: price?.revision ?? null,
          pricePublished: price != null && price.revision === pack.publishedPriceRevision,
          mrpPaise: price?.mrpPaise ?? null,
          sellingPricePaise: price?.sellingPricePaise ?? null,
          ...(access.privatePrices
            ? {
                retailerPricePaise: price?.tradeRatePaise ?? null,
                distributorPricePaise: price?.distributorRatePaise ?? null,
                minimumPricePaise: price?.minimumPricePaise ?? null,
              }
            : {}),
          ...(access.costs ? { unitCostPaise: cost?.unitCostPaise ?? null } : {}),
          minStockAlert: pack.minStockAlert,
          plannedPacks: pack.plannedPacks,
        };
      });
  });
}

