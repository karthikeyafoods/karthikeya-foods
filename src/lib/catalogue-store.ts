/**
 * Database-backed catalogue (sign-off: Catalogue publishing rule).
 *
 * - Product text and pack prices are separate, each with numbered revisions
 *   that are never edited. A change is a new draft revision.
 * - Edits name the revision they started from; a newer revision wins and the
 *   edit is refused as stale.
 * - Only the owner publishes or rolls back. Customers see only the published
 *   revision of each, so product, category, search and sitemap change together.
 * - Trade rates and other private fields never leave through public readers.
 * - Money is integer paise; a selling price above the pack MRP is refused.
 */
import { and, asc, desc, eq, inArray, isNull, max } from "drizzle-orm";
import { audit } from "./audit";
import { matchesQuery, type Category } from "./catalogue";
import type { Db } from "./db";
import { priceRevisions, productRevisions, products, publications, variants } from "./db/schema";
import type { StaffRole } from "./roles";

export type Actor = { id: string; role: StaffRole };
export type Failure = { ok: false; status: number; code: string; message: string; details?: unknown };
const fail = (status: number, code: string, message: string, details?: unknown): Failure => ({
  ok: false,
  status,
  code,
  message,
  ...(details === undefined ? {} : { details }),
});

const CATEGORIES: readonly Category[] = ["podi", "pickle"];
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKU_RE = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

// ---------------------------------------------------------------- content shapes

export type ProductContent = {
  name: string;
  aliases: string[];
  description: string | null;
  ingredients: string | null;
  allergens: string[];
  storage: string | null;
  packText: unknown;
};

export type PriceFields = {
  mrpPaise: number | null;
  sellingPricePaise: number | null;
  tradeRatePaise: number | null;
};

/** What a customer may see. Built field by field so private columns cannot leak. */
export type PublicVariant = {
  sku: string;
  weightGrams: number | null;
  mrpPaise: number | null;
  sellingPricePaise: number | null;
  /** False while the selling price is pending. Stock is checked at checkout. */
  priced: boolean;
};

export type PublicProduct = {
  slug: string;
  category: Category;
  name: string;
  description: string | null;
  ingredients: string | null;
  allergens: string[];
  storage: string | null;
  packText: unknown;
  revision: number;
  variants: PublicVariant[];
  fromPricePaise: number | null;
};

function isPaise(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function optionalText(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") throw new TypeError("text");
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function optionalList(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new TypeError("list");
  return [...new Set(value.map((item: string) => item.trim().toLowerCase()).filter(Boolean))];
}

/** Checks a price set: integer paise, and a selling price needs an MRP it does not exceed. */
export function priceProblems(price: PriceFields): string[] {
  const problems: string[] = [];
  const labels = { mrpPaise: "MRP", sellingPricePaise: "Selling price", tradeRatePaise: "Trade rate" } as const;
  for (const key of Object.keys(labels) as Array<keyof PriceFields>) {
    const value = price[key];
    if (value !== null && !isPaise(value)) problems.push(`${labels[key]} must be a whole number of paise, 0 or more.`);
  }
  if (price.sellingPricePaise != null && price.mrpPaise == null) {
    problems.push("A selling price needs the pack MRP first.");
  }
  if (isPaise(price.sellingPricePaise) && isPaise(price.mrpPaise) && price.sellingPricePaise > price.mrpPaise) {
    problems.push("The selling price cannot be above the pack MRP.");
  }
  return problems;
}

// ---------------------------------------------------------------- import

export type ImportRowResult =
  | { row: number; sku: string; ok: true; action: "create" | "exists" }
  | { row: number; sku: string; ok: false; reason: string };

type ParsedRow = {
  sku: string;
  slug: string;
  category: Category;
  weightGrams: number | null;
  plannedPacks: number | null;
  content: ProductContent;
  price: PriceFields | null;
};

function parseImportRow(raw: unknown): { ok: true; row: ParsedRow } | { ok: false; reason: string; sku: string } {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const sku = typeof value.sku === "string" ? value.sku.trim().toUpperCase() : "";
  const bad = (reason: string) => ({ ok: false as const, reason, sku });
  if (!SKU_RE.test(sku)) return bad("SKU must be capital letters, digits and hyphens, e.g. KF-PALLI-100.");
  const slug = typeof value.slug === "string" ? value.slug.trim() : "";
  if (!SLUG_RE.test(slug)) return bad("Slug must be lower-case words joined by hyphens, e.g. palli-karam-podi.");
  if (!CATEGORIES.includes(value.category as Category)) return bad("Category must be podi or pickle.");
  const name = typeof value.name === "string" ? value.name.trim() : "";
  if (!name) return bad("Name is required.");
  const weightGrams = value.weightGrams ?? null;
  if (weightGrams !== null && !(Number.isInteger(weightGrams) && (weightGrams as number) > 0)) {
    return bad("Weight must be whole grams.");
  }
  const plannedPacks = value.plannedPacks ?? null;
  if (plannedPacks !== null && !(Number.isInteger(plannedPacks) && (plannedPacks as number) >= 0)) {
    return bad("Planned packs must be a whole number.");
  }
  let content: ProductContent;
  try {
    content = {
      name,
      aliases: optionalList(value.aliases) ?? [],
      allergens: optionalList(value.allergens) ?? [],
      description: optionalText(value.description) ?? null,
      ingredients: optionalText(value.ingredients) ?? null,
      storage: optionalText(value.storage) ?? null,
      packText: value.packText ?? null,
    };
  } catch {
    return bad("Aliases and allergens must be lists of words; text fields must be text.");
  }
  const hasPrice = ["mrpPaise", "sellingPricePaise", "tradeRatePaise"].some((key) => value[key] != null);
  const price: PriceFields | null = hasPrice
    ? {
        mrpPaise: (value.mrpPaise ?? null) as number | null,
        sellingPricePaise: (value.sellingPricePaise ?? null) as number | null,
        tradeRatePaise: (value.tradeRatePaise ?? null) as number | null,
      }
    : null;
  if (price) {
    const problems = priceProblems(price);
    if (problems.length) return bad(problems.join(" "));
  }
  return {
    ok: true,
    row: {
      sku,
      slug,
      category: value.category as Category,
      weightGrams: weightGrams as number | null,
      plannedPacks: plannedPacks as number | null,
      content,
      price,
    },
  };
}

/**
 * Create draft products from rows. Dry run reports what would happen.
 * Existing SKUs are left alone, so re-running an import is safe.
 * The whole import commits or nothing does. Prices arrive as drafts.
 */
export async function importCatalogue(
  db: Db,
  actor: Actor | null,
  rows: unknown,
  options: { dryRun: boolean },
): Promise<{ ok: true; dryRun: boolean; created: number; results: ImportRowResult[] } | Failure> {
  if (!Array.isArray(rows) || rows.length === 0) return fail(400, "invalid_fields", "Send at least one row.");
  if (rows.length > 500) return fail(400, "invalid_fields", "Import at most 500 rows at a time.");

  const existing = await db
    .select({ sku: variants.sku, slug: products.slug })
    .from(variants)
    .innerJoin(products, eq(variants.productId, products.id));
  const existingSkus = new Map(existing.map((row) => [row.sku, row.slug]));
  const existingSlugs = new Set(existing.map((row) => row.slug));

  const results: ImportRowResult[] = [];
  const toCreate: ParsedRow[] = [];
  const seenSku = new Set<string>();
  const seenSlug = new Set<string>();

  rows.forEach((raw, index) => {
    const row = index + 1;
    const parsed = parseImportRow(raw);
    if (!parsed.ok) {
      results.push({ row, sku: parsed.sku, ok: false, reason: parsed.reason });
      return;
    }
    const { sku, slug } = parsed.row;
    if (seenSku.has(sku) || seenSlug.has(slug)) {
      results.push({ row, sku, ok: false, reason: "This SKU or slug appears twice in the file." });
      return;
    }
    seenSku.add(sku);
    seenSlug.add(slug);
    if (existingSkus.has(sku)) {
      if (existingSkus.get(sku) !== slug) {
        results.push({ row, sku, ok: false, reason: `SKU already belongs to ${existingSkus.get(sku)}.` });
      } else {
        results.push({ row, sku, ok: true, action: "exists" });
      }
      return;
    }
    if (existingSlugs.has(slug)) {
      results.push({ row, sku, ok: false, reason: "Slug is already used by another product." });
      return;
    }
    results.push({ row, sku, ok: true, action: "create" });
    toCreate.push(parsed.row);
  });

  const rejected = results.some((result) => !result.ok);
  if (options.dryRun || rejected) {
    return { ok: true, dryRun: options.dryRun || rejected, created: 0, results };
  }

  await db.transaction(async (tx) => {
    for (const row of toCreate) {
      const [product] = await tx
        .insert(products)
        .values({ slug: row.slug, category: row.category })
        .returning({ id: products.id });
      await tx.insert(productRevisions).values({
        productId: product.id,
        revision: 1,
        ...row.content,
        createdBy: actor?.id ?? null,
      });
      const [variant] = await tx
        .insert(variants)
        .values({ productId: product.id, sku: row.sku, weightGrams: row.weightGrams, plannedPacks: row.plannedPacks })
        .returning({ id: variants.id });
      if (row.price) {
        await tx.insert(priceRevisions).values({
          variantId: variant.id,
          revision: 1,
          ...row.price,
          note: "Imported",
          createdBy: actor?.id ?? null,
        });
      }
    }
    await audit(tx, {
      actor,
      action: "catalogue.imported",
      entityType: "catalogue",
      after: { created: toCreate.map((row) => row.sku) },
    });
  });
  return { ok: true, dryRun: false, created: toCreate.length, results };
}

// ---------------------------------------------------------------- lookups

async function productBySlug(db: Pick<Db, "select">, slug: string) {
  const [row] = await db.select().from(products).where(eq(products.slug, slug)).limit(1);
  return row ?? null;
}

async function variantBySku(db: Pick<Db, "select">, sku: string) {
  const [row] = await db.select().from(variants).where(eq(variants.sku, sku)).limit(1);
  return row ?? null;
}

async function latestProductRevision(db: Pick<Db, "select">, productId: string) {
  const [row] = await db
    .select()
    .from(productRevisions)
    .where(eq(productRevisions.productId, productId))
    .orderBy(desc(productRevisions.revision))
    .limit(1);
  return row ?? null;
}

async function latestPriceRevision(db: Pick<Db, "select">, variantId: string) {
  const [row] = await db
    .select()
    .from(priceRevisions)
    .where(eq(priceRevisions.variantId, variantId))
    .orderBy(desc(priceRevisions.revision))
    .limit(1);
  return row ?? null;
}

function contentOf(row: typeof productRevisions.$inferSelect): ProductContent {
  return {
    name: row.name,
    aliases: row.aliases,
    description: row.description,
    ingredients: row.ingredients,
    allergens: row.allergens,
    storage: row.storage,
    packText: row.packText,
  };
}

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: string; cause?: { code?: string } })?.cause?.code ?? (error as { code?: string })?.code;
  return code === "23505";
}

// ---------------------------------------------------------------- drafts

/** Save product text as a new draft revision. Fields left out keep their current value. */
export async function draftProduct(
  db: Db,
  actor: Actor,
  slug: string,
  input: { baseRevision?: unknown; content?: unknown },
): Promise<{ ok: true; revision: number } | Failure> {
  const product = await productBySlug(db, slug);
  if (!product) return fail(404, "not_found", "No product with that slug.");
  const latest = await latestProductRevision(db, product.id);
  if (!latest) return fail(409, "no_revision", "This product has no text yet.");
  if (input.baseRevision !== latest.revision) {
    return fail(409, "stale_revision", "Someone saved a newer version. Reload it and make your change again.", {
      latestRevision: latest.revision,
    });
  }
  const raw = (input.content && typeof input.content === "object" ? input.content : {}) as Record<string, unknown>;
  let next: ProductContent;
  try {
    const name = optionalText(raw.name);
    if (name === null) return fail(400, "invalid_fields", "Name cannot be blank.", { fields: { name: "required" } });
    next = {
      name: name ?? latest.name,
      aliases: optionalList(raw.aliases) ?? latest.aliases,
      allergens: optionalList(raw.allergens) ?? latest.allergens,
      description: optionalText(raw.description) === undefined ? latest.description : optionalText(raw.description)!,
      ingredients: optionalText(raw.ingredients) === undefined ? latest.ingredients : optionalText(raw.ingredients)!,
      storage: optionalText(raw.storage) === undefined ? latest.storage : optionalText(raw.storage)!,
      packText: raw.packText === undefined ? latest.packText : raw.packText,
    };
  } catch {
    return fail(400, "invalid_fields", "Aliases and allergens must be lists of words; text fields must be text.");
  }
  const revision = latest.revision + 1;
  try {
    await db.transaction(async (tx) => {
      await tx.insert(productRevisions).values({ productId: product.id, revision, ...next, createdBy: actor.id });
      await audit(tx, {
        actor,
        action: "product.drafted",
        entityType: "product",
        entityId: slug,
        before: { revision: latest.revision },
        after: { revision, ...next },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return fail(409, "stale_revision", "Someone saved a newer version. Reload it and make your change again.");
    }
    throw error;
  }
  return { ok: true, revision };
}

/** Save a price change as a new draft revision. Customers do not see it until the owner publishes. */
export async function draftPrice(
  db: Db,
  actor: Actor,
  sku: string,
  input: { baseRevision: unknown; mrpPaise?: unknown; sellingPricePaise?: unknown; tradeRatePaise?: unknown; note?: unknown },
): Promise<{ ok: true; revision: number } | Failure> {
  const variant = await variantBySku(db, sku);
  if (!variant) return fail(404, "not_found", "No pack with that SKU.");
  const latest = await latestPriceRevision(db, variant.id);
  const latestRevision = latest?.revision ?? null;
  if ((input.baseRevision ?? null) !== latestRevision) {
    return fail(409, "stale_revision", "Someone saved a newer price. Reload it and make your change again.", {
      latestRevision,
    });
  }
  const pick = (value: unknown, current: number | null | undefined) =>
    (value === undefined ? (current ?? null) : value) as number | null;
  const next: PriceFields = {
    mrpPaise: pick(input.mrpPaise, latest?.mrpPaise),
    sellingPricePaise: pick(input.sellingPricePaise, latest?.sellingPricePaise),
    tradeRatePaise: pick(input.tradeRatePaise, latest?.tradeRatePaise),
  };
  const problems = priceProblems(next);
  if (problems.length) return fail(422, "invalid_price", problems.join(" "), { problems });
  const note = typeof input.note === "string" && input.note.trim() ? input.note.trim() : null;
  const revision = (latestRevision ?? 0) + 1;
  try {
    await db.transaction(async (tx) => {
      await tx.insert(priceRevisions).values({ variantId: variant.id, revision, ...next, note, createdBy: actor.id });
      await audit(tx, {
        actor,
        action: "price.drafted",
        entityType: "variant",
        entityId: sku,
        before: latest ? { revision: latest.revision, mrpPaise: latest.mrpPaise, sellingPricePaise: latest.sellingPricePaise, tradeRatePaise: latest.tradeRatePaise } : null,
        after: { revision, ...next, note },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return fail(409, "stale_revision", "Someone saved a newer price. Reload it and make your change again.");
    }
    throw error;
  }
  return { ok: true, revision };
}

// ---------------------------------------------------------------- readiness & public shape

type VariantRow = typeof variants.$inferSelect;
type PriceRow = typeof priceRevisions.$inferSelect;

function publicVariant(variant: VariantRow, price: PriceRow | null): PublicVariant {
  return {
    sku: variant.sku,
    weightGrams: variant.weightGrams,
    mrpPaise: price?.mrpPaise ?? null,
    sellingPricePaise: price?.sellingPricePaise ?? null,
    priced: price?.sellingPricePaise != null,
  };
}

function publicProduct(
  product: typeof products.$inferSelect,
  revision: typeof productRevisions.$inferSelect,
  packs: Array<{ variant: VariantRow; price: PriceRow | null }>,
): PublicProduct {
  const shown = packs.map(({ variant, price }) => publicVariant(variant, price));
  const prices = shown.flatMap((item) => (item.sellingPricePaise == null ? [] : [item.sellingPricePaise]));
  return {
    slug: product.slug,
    category: product.category,
    name: revision.name,
    description: revision.description,
    ingredients: revision.ingredients,
    allergens: revision.allergens,
    storage: revision.storage,
    packText: revision.packText,
    revision: revision.revision,
    variants: shown,
    fromPricePaise: prices.length ? Math.min(...prices) : null,
  };
}

/** What still blocks publication. Customers must see complete, approved details. */
export function readinessProblems(
  content: ProductContent,
  packs: Array<{ variant: VariantRow; price: PriceRow | null }>,
): string[] {
  const missing: string[] = [];
  if (!content.ingredients) missing.push("Ingredients");
  if (!content.storage) missing.push("Storage instructions");
  if (packs.length === 0) missing.push("At least one pack");
  for (const { variant, price } of packs) {
    if (!variant.weightGrams) missing.push(`${variant.sku}: net weight`);
    if (price?.mrpPaise == null) missing.push(`${variant.sku}: published MRP`);
    if (price?.sellingPricePaise == null) missing.push(`${variant.sku}: published selling price`);
  }
  return missing;
}

async function packsWithPrices(
  db: Pick<Db, "select">,
  productIds: string[],
  which: "published" | "latest",
): Promise<Map<string, Array<{ variant: VariantRow; price: PriceRow | null }>>> {
  const out = new Map<string, Array<{ variant: VariantRow; price: PriceRow | null }>>();
  if (productIds.length === 0) return out;
  const variantRows = await db
    .select()
    .from(variants)
    .where(inArray(variants.productId, productIds))
    .orderBy(asc(variants.weightGrams), asc(variants.sku));
  const priceRows = variantRows.length
    ? await db
        .select()
        .from(priceRevisions)
        .where(
          inArray(
            priceRevisions.variantId,
            variantRows.map((row) => row.id),
          ),
        )
    : [];
  for (const variant of variantRows) {
    const own = priceRows.filter((row) => row.variantId === variant.id);
    const price =
      which === "published"
        ? (own.find((row) => row.revision === variant.publishedPriceRevision) ?? null)
        : (own.sort((a, b) => b.revision - a.revision)[0] ?? null);
    const list = out.get(variant.productId) ?? [];
    list.push({ variant, price });
    out.set(variant.productId, list);
  }
  return out;
}

// ---------------------------------------------------------------- publish & rollback

async function recordPublication(
  tx: Pick<Db, "insert">,
  target: "product" | "price",
  entityId: string,
  revision: number,
  actor: Actor,
) {
  await tx.insert(publications).values({ target, entityId, revision, publishedBy: actor.id });
}

/** Owner publishes a product text revision. Refused until the product is complete. */
export async function publishProduct(
  db: Db,
  actor: Actor,
  slug: string,
  revision: unknown,
): Promise<{ ok: true; revision: number } | Failure> {
  if (actor.role !== "owner") return fail(403, "owner_required", "Only the owner publishes.");
  const product = await productBySlug(db, slug);
  if (!product) return fail(404, "not_found", "No product with that slug.");
  if (!Number.isInteger(revision)) return fail(400, "invalid_fields", "Say which revision to publish.");
  const [row] = await db
    .select()
    .from(productRevisions)
    .where(and(eq(productRevisions.productId, product.id), eq(productRevisions.revision, revision as number)))
    .limit(1);
  if (!row) return fail(404, "not_found", "That revision does not exist.");
  if (product.publishState === "published" && product.publishedRevision === row.revision) {
    return fail(409, "already_published", "That revision is already live.");
  }
  const packs = (await packsWithPrices(db, [product.id], "published")).get(product.id) ?? [];
  const missing = readinessProblems(contentOf(row), packs);
  if (missing.length) {
    return fail(422, "not_ready", `Not ready to publish. Missing: ${missing.join(", ")}.`, { missing });
  }
  await db.transaction(async (tx) => {
    await tx
      .update(products)
      .set({ publishState: "published", publishedRevision: row.revision })
      .where(eq(products.id, product.id));
    await tx
      .update(productRevisions)
      .set({ approvedBy: actor.id })
      .where(and(eq(productRevisions.productId, product.id), eq(productRevisions.revision, row.revision)));
    await recordPublication(tx, "product", product.id, row.revision, actor);
    await audit(tx, {
      actor,
      action: "product.published",
      entityType: "product",
      entityId: slug,
      before: { publishState: product.publishState, revision: product.publishedRevision },
      after: { publishState: "published", revision: row.revision },
    });
  });
  return { ok: true, revision: row.revision };
}

/** Owner publishes a price revision for one pack. Existing order lines keep their own snapshot. */
export async function publishPrice(
  db: Db,
  actor: Actor,
  sku: string,
  revision: unknown,
): Promise<{ ok: true; revision: number } | Failure> {
  if (actor.role !== "owner") return fail(403, "owner_required", "Only the owner publishes prices.");
  const variant = await variantBySku(db, sku);
  if (!variant) return fail(404, "not_found", "No pack with that SKU.");
  if (!Number.isInteger(revision)) return fail(400, "invalid_fields", "Say which price revision to publish.");
  const [row] = await db
    .select()
    .from(priceRevisions)
    .where(and(eq(priceRevisions.variantId, variant.id), eq(priceRevisions.revision, revision as number)))
    .limit(1);
  if (!row) return fail(404, "not_found", "That price revision does not exist.");
  if (variant.publishedPriceRevision === row.revision) {
    return fail(409, "already_published", "That price is already live.");
  }
  const problems = priceProblems({
    mrpPaise: row.mrpPaise,
    sellingPricePaise: row.sellingPricePaise,
    tradeRatePaise: row.tradeRatePaise,
  });
  if (problems.length) return fail(422, "invalid_price", problems.join(" "));
  await db.transaction(async (tx) => {
    await tx.update(variants).set({ publishedPriceRevision: row.revision }).where(eq(variants.id, variant.id));
    await tx
      .update(priceRevisions)
      .set({ publishedBy: actor.id, publishedAt: new Date() })
      .where(and(eq(priceRevisions.variantId, variant.id), eq(priceRevisions.revision, row.revision)));
    await recordPublication(tx, "price", variant.id, row.revision, actor);
    await audit(tx, {
      actor,
      action: "price.published",
      entityType: "variant",
      entityId: sku,
      before: { revision: variant.publishedPriceRevision },
      after: { revision: row.revision, mrpPaise: row.mrpPaise, sellingPricePaise: row.sellingPricePaise },
    });
  });
  return { ok: true, revision: row.revision };
}

/**
 * Owner undoes the publication in force. The previous published revision
 * comes back; if there is none, the product returns to draft or the price to pending.
 * Stock and existing orders are untouched.
 */
export async function rollback(
  db: Db,
  actor: Actor,
  target: "product" | "price",
  key: string,
  reason: unknown,
): Promise<{ ok: true; revision: number | null } | Failure> {
  if (actor.role !== "owner") return fail(403, "owner_required", "Only the owner rolls back.");
  if (typeof reason !== "string" || !reason.trim()) {
    return fail(400, "invalid_fields", "Give a reason for the rollback.", { fields: { reason: "required" } });
  }
  const entity = target === "product" ? await productBySlug(db, key) : await variantBySku(db, key);
  if (!entity) return fail(404, "not_found", target === "product" ? "No product with that slug." : "No pack with that SKU.");

  const live = await db
    .select()
    .from(publications)
    .where(and(eq(publications.target, target), eq(publications.entityId, entity.id), isNull(publications.rolledBackAt)))
    .orderBy(desc(publications.id))
    .limit(2);
  if (live.length === 0) return fail(409, "nothing_published", "Nothing is published to roll back.");
  const [current, previous] = live;
  const restored = previous?.revision ?? null;

  await db.transaction(async (tx) => {
    await tx
      .update(publications)
      .set({ rolledBackAt: new Date(), rolledBackBy: actor.id, rollbackReason: reason.trim() })
      .where(eq(publications.id, current.id));
    if (target === "product") {
      await tx
        .update(products)
        .set({ publishedRevision: restored, publishState: restored == null ? "draft" : "published" })
        .where(eq(products.id, entity.id));
    } else {
      await tx.update(variants).set({ publishedPriceRevision: restored }).where(eq(variants.id, entity.id));
    }
    await audit(tx, {
      actor,
      action: `${target}.rolled_back`,
      entityType: target === "product" ? "product" : "variant",
      entityId: key,
      reason: reason.trim(),
      before: { revision: current.revision },
      after: { revision: restored },
    });
  });
  return { ok: true, revision: restored };
}

// ---------------------------------------------------------------- public readers

/** Published products with their search aliases (aliases are used for matching, not shown). */
async function publishedProducts(
  db: Pick<Db, "select">,
  slug?: string,
): Promise<Array<{ item: PublicProduct; aliases: string[] }>> {
  const productRows = await db
    .select()
    .from(products)
    .where(slug ? and(eq(products.publishState, "published"), eq(products.slug, slug)) : eq(products.publishState, "published"));
  const live = productRows.filter((row) => row.publishedRevision != null);
  if (live.length === 0) return [];
  const revisionRows = await db
    .select()
    .from(productRevisions)
    .where(
      inArray(
        productRevisions.productId,
        live.map((row) => row.id),
      ),
    );
  const packs = await packsWithPrices(
    db,
    live.map((row) => row.id),
    "published",
  );
  return live.flatMap((product) => {
    const revision = revisionRows.find((row) => row.productId === product.id && row.revision === product.publishedRevision);
    return revision
      ? [{ item: publicProduct(product, revision, packs.get(product.id) ?? []), aliases: revision.aliases }]
      : [];
  });
}

export type CatalogueQuery = { category?: string | null; q?: string | null; sort?: string | null };
export const SORTS = ["featured", "price-asc", "price-desc", "name"] as const;

/** The shop: published products only, with the categories that have something in them. */
export async function listPublicCatalogue(db: Db, query: CatalogueQuery = {}) {
  const all = await publishedProducts(db);
  const categories = CATEGORIES.map((category) => ({
    category,
    count: all.filter(({ item }) => item.category === category).length,
  })).filter((entry) => entry.count > 0);

  const category = CATEGORIES.includes(query.category as Category) ? (query.category as Category) : null;
  const q = query.q?.trim() ?? "";
  const sort = (SORTS as readonly string[]).includes(query.sort ?? "") ? (query.sort as (typeof SORTS)[number]) : "featured";

  let items = all
    .filter(({ item, aliases }) => (!category || item.category === category) && (!q || matchesQuery({ name: item.name, category: item.category, aliases }, q)))
    .map(({ item }) => item);
  const price = (item: PublicProduct) => item.fromPricePaise ?? Number.MAX_SAFE_INTEGER;
  items = [...items].sort((a, b) => {
    if (sort === "price-asc") return price(a) - price(b) || a.name.localeCompare(b.name);
    if (sort === "price-desc") return price(b) - price(a) || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name);
  });
  return { categories, filters: { category, q, sort }, products: items };
}

/** One product page, by its stable slug (pack QR codes point here). Drafts are not found. */
export async function getPublicProduct(db: Db, slug: string): Promise<PublicProduct | null> {
  return (await publishedProducts(db, slug))[0]?.item ?? null;
}

/** Slugs and categories for the sitemap; draft products and empty categories are left out. */
export async function sitemapEntries(db: Db) {
  const all = (await publishedProducts(db)).map(({ item }) => item);
  return {
    categories: CATEGORIES.filter((category) => all.some((item) => item.category === category)),
    slugs: all.map((item) => item.slug),
  };
}

// ---------------------------------------------------------------- staff readers

export type StaffPrice = { revision: number; mrpPaise: number | null; sellingPricePaise: number | null; tradeRatePaise?: number | null };

function staffPrice(row: PriceRow | null, includePrivate: boolean): StaffPrice | null {
  if (!row) return null;
  return {
    revision: row.revision,
    mrpPaise: row.mrpPaise,
    sellingPricePaise: row.sellingPricePaise,
    ...(includePrivate ? { tradeRatePaise: row.tradeRatePaise } : {}),
  };
}

/** Every product with its live and draft state. Trade rates only for owner and finance. */
export async function staffCatalogue(db: Db, includePrivate: boolean) {
  const productRows = await db.select().from(products).orderBy(asc(products.category), asc(products.slug));
  const ids = productRows.map((row) => row.id);
  const latestRevisions = ids.length
    ? await db
        .select({ productId: productRevisions.productId, latest: max(productRevisions.revision) })
        .from(productRevisions)
        .where(inArray(productRevisions.productId, ids))
        .groupBy(productRevisions.productId)
    : [];
  const revisionRows = ids.length ? await db.select().from(productRevisions).where(inArray(productRevisions.productId, ids)) : [];
  const published = await packsWithPrices(db, ids, "published");
  const latest = await packsWithPrices(db, ids, "latest");

  return productRows.map((product) => {
    const latestRevision = latestRevisions.find((row) => row.productId === product.id)?.latest ?? null;
    const draft = revisionRows.find((row) => row.productId === product.id && row.revision === latestRevision);
    const livePacks = published.get(product.id) ?? [];
    const draftPacks = latest.get(product.id) ?? [];
    return {
      slug: product.slug,
      category: product.category,
      publishState: product.publishState,
      publishedRevision: product.publishedRevision,
      latestRevision,
      name: draft?.name ?? null,
      hasUnpublishedText: latestRevision != null && latestRevision !== product.publishedRevision,
      packs: livePacks.map(({ variant, price }) => {
        const newest = draftPacks.find((entry) => entry.variant.id === variant.id)?.price ?? null;
        return {
          sku: variant.sku,
          weightGrams: variant.weightGrams,
          plannedPacks: variant.plannedPacks,
          taxRateBasisPoints: variant.taxRateBasisPoints,
          hsnCode: variant.hsnCode,
          livePrice: staffPrice(price, includePrivate),
          latestPrice: staffPrice(newest, includePrivate),
          hasUnpublishedPrice: newest != null && newest.revision !== variant.publishedPriceRevision,
        };
      }),
    };
  });
}

/**
 * Staff preview: how the product page would look with a given text revision
 * (default: newest) and each pack's newest price, plus what blocks publishing.
 */
export async function previewProduct(db: Db, slug: string, revision?: number | null) {
  const product = await productBySlug(db, slug);
  if (!product) return fail(404, "not_found", "No product with that slug.");
  const row = revision
    ? (
        await db
          .select()
          .from(productRevisions)
          .where(and(eq(productRevisions.productId, product.id), eq(productRevisions.revision, revision)))
          .limit(1)
      )[0]
    : await latestProductRevision(db, product.id);
  if (!row) return fail(404, "not_found", "That revision does not exist.");
  const draftPacks = (await packsWithPrices(db, [product.id], "latest")).get(product.id) ?? [];
  const livePacks = (await packsWithPrices(db, [product.id], "published")).get(product.id) ?? [];
  return {
    ok: true as const,
    preview: publicProduct(product, row, draftPacks),
    live: await getPublicProduct(db, slug),
    readiness: { textRevision: row.revision, missingForPublish: readinessProblems(contentOf(row), livePacks) },
  };
}

/** Rows for the owner/finance price export. */
export async function priceExportRows(db: Db) {
  const catalogueRows = await staffCatalogue(db, true);
  return catalogueRows.flatMap((product) =>
    product.packs.map((pack) => ({
      sku: pack.sku,
      slug: product.slug,
      name: product.name ?? "",
      publishState: product.publishState,
      livePriceRevision: pack.livePrice?.revision ?? null,
      mrpPaise: pack.livePrice?.mrpPaise ?? null,
      sellingPricePaise: pack.livePrice?.sellingPricePaise ?? null,
      tradeRatePaise: pack.livePrice?.tradeRatePaise ?? null,
      draftPriceRevision: pack.hasUnpublishedPrice ? (pack.latestPrice?.revision ?? null) : null,
      draftMrpPaise: pack.hasUnpublishedPrice ? (pack.latestPrice?.mrpPaise ?? null) : null,
      draftSellingPricePaise: pack.hasUnpublishedPrice ? (pack.latestPrice?.sellingPricePaise ?? null) : null,
      draftTradeRatePaise: pack.hasUnpublishedPrice ? (pack.latestPrice?.tradeRatePaise ?? null) : null,
    })),
  );
}
