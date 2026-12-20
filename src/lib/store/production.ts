/**
 * Raw and packaging materials, confidential recipes and production batches.
 *
 * - Material lots arrive "pending QC" (from a goods receipt or an opening
 *   count) and must be released by someone with production.approve before
 *   production can use them. Rejected lots are never issued.
 * - Recipes are confidential (production.recipes). Quantities are typed in
 *   by people; nothing here invents one. A recipe version is usable only
 *   after someone other than its author approves it.
 * - A batch is planned from the approved recipe; starting it issues the
 *   scaled quantities from released, in-date lots, earliest expiry first,
 *   all or nothing. Completing it records the packs made and creates an
 *   unreleased finished lot. Quality then releases or rejects it, and the
 *   person who completed it cannot release it (Super Admin excepted).
 *   Nothing is released automatically.
 * - Costs: material cost comes from each lot's recorded cost. If any lot has
 *   no cost, or labour or overhead were not entered, the batch cost is
 *   marked incomplete. The batch cost is never written to the product cost
 *   automatically; the owner chooses to use it.
 */
import { and, asc, desc, eq, gte, inArray, isNull, max, or, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { audit } from "../audit";
import type { StaffIdentity } from "../auth/staff";
import {
  batchMaterials,
  lots,
  materialLots,
  materialMovements,
  materials,
  productionBatches,
  productRevisions,
  products,
  recipeLines,
  recipes,
  stockMovements,
  suppliers,
  variants,
} from "../db/schema";
import { can, isSuperAdmin } from "../roles";
import { Abort, fail, isCalendarDate, isUniqueViolation, istDate, lotDateProblem, type Exec, type Failure } from "./common";

type Staff = StaffIdentity;
const CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;
const UNITS = ["g", "ml", "pcs"] as const;
const clean = (value: unknown, max = 200) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
const code = (value: unknown) => (typeof value === "string" ? value.trim().toUpperCase() : "");
const whole = (value: unknown, min = 0) => Number.isInteger(value) && (value as number) >= min;

// ---------------------------------------------------------------- materials

export async function saveMaterial(db: Exec, actor: Staff, input: Record<string, unknown>, options: { create: boolean }): Promise<{ ok: true; code: string } | Failure> {
  const materialCode = code(input.code);
  if (!CODE_RE.test(materialCode)) return fail(400, "invalid_fields", "A material code is 2 to 30 capital letters, digits or hyphens, e.g. GROUNDNUT.");
  const name = clean(input.name, 120);
  if (options.create && !name) return fail(400, "invalid_fields", "Give the material a name.");
  if (options.create && input.kind !== "raw" && input.kind !== "packaging") return fail(400, "invalid_fields", "Choose raw or packaging.");
  if (options.create && !(UNITS as readonly unknown[]).includes(input.unit)) return fail(400, "invalid_fields", "Choose the unit: g, ml or pcs.");
  if (input.minStock !== undefined && input.minStock !== null && !whole(input.minStock)) return fail(400, "invalid_fields", "Minimum stock is a whole number, 0 or more.");
  if (options.create) {
    try {
      await db.insert(materials).values({ code: materialCode, name: name!, kind: input.kind as "raw", unit: input.unit as "g", minStock: (input.minStock as number | null | undefined) ?? null, createdBy: actor.id });
    } catch (error) {
      if (isUniqueViolation(error)) return fail(409, "duplicate_code", "That material code is already in use.");
      throw error;
    }
    await audit(db, { actor, action: "material.created", entityType: "material", entityId: materialCode, after: { name, kind: input.kind, unit: input.unit } });
    return { ok: true, code: materialCode };
  }
  const [row] = await db.select().from(materials).where(eq(materials.code, materialCode)).limit(1);
  if (!row) return fail(404, "not_found", "No material with that code.");
  const changes: Partial<typeof materials.$inferInsert> = {};
  if (name) changes.name = name;
  if (input.minStock !== undefined) changes.minStock = input.minStock as number | null;
  if (typeof input.active === "boolean") changes.active = input.active;
  await db.update(materials).set(changes).where(eq(materials.id, row.id));
  await audit(db, { actor, action: "material.updated", entityType: "material", entityId: materialCode, before: { name: row.name, minStock: row.minStock, active: row.active }, after: changes });
  return { ok: true, code: materialCode };
}

const lotOnHand = sql<number>`coalesce((select sum(mm.quantity) from material_movements mm where mm.material_lot_id = "material_lots"."id"), 0)::int`;

/** Materials with stock: released (usable), pending QC, and low-stock flags. Cost only with costs.view. */
export async function listMaterials(db: Exec, who: Pick<Staff, "permissions" | "roleKey">, now = new Date()) {
  const today = istDate(now);
  const rows = await db.select().from(materials).orderBy(asc(materials.kind), asc(materials.name));
  const lotRows = await db
    .select({ id: materialLots.id, lotCode: materialLots.lotCode, materialId: materialLots.materialId, state: materialLots.state, bestBefore: materialLots.bestBefore, receivedOn: materialLots.receivedOn, receivedQuantity: materialLots.receivedQuantity, costPaise: materialLots.costPaise, supplier: suppliers.name, onHand: lotOnHand })
    .from(materialLots)
    .leftJoin(suppliers, eq(suppliers.id, materialLots.supplierId))
    .orderBy(asc(materialLots.bestBefore), asc(materialLots.receivedOn));
  const showCost = can(who, "costs.view");
  return rows.map((row) => {
    const mine = lotRows.filter((lot) => lot.materialId === row.id && lot.onHand > 0);
    const usable = mine.filter((lot) => lot.state === "released" && (!lot.bestBefore || lot.bestBefore >= today)).reduce((sum, lot) => sum + lot.onHand, 0);
    return {
      code: row.code,
      name: row.name,
      kind: row.kind,
      unit: row.unit,
      minStock: row.minStock,
      active: row.active,
      usable,
      pendingQc: mine.filter((lot) => lot.state === "pending_qc").reduce((sum, lot) => sum + lot.onHand, 0),
      low: row.minStock != null && usable <= row.minStock,
      lots: mine.map((lot) => ({
        lotCode: lot.lotCode,
        state: lot.state,
        bestBefore: lot.bestBefore,
        receivedOn: lot.receivedOn,
        onHand: lot.onHand,
        supplier: lot.supplier,
        expired: !!lot.bestBefore && lot.bestBefore < today,
        ...(showCost ? { costPaise: lot.costPaise, receivedQuantity: lot.receivedQuantity } : {}),
      })),
    };
  });
}

/**
 * Record a material lot outside a goods receipt (an opening count, a gift
 * sample). Body: { materialCode, lotCode, quantity, costPaise?, receivedOn, bestBefore?, reason }.
 */
export async function receiveMaterialLot(db: Exec, actor: Staff, input: Record<string, unknown>, extra: { supplierId?: string | null; goodsReceiptId?: string | null; purchaseOrderLineId?: string | null } = {}): Promise<{ ok: true; lotCode: string } | Failure> {
  const lotCode = code(input.lotCode);
  if (!/^[A-Z0-9][A-Z0-9-]{1,39}$/.test(lotCode)) return fail(400, "invalid_fields", "A lot code is letters, digits or hyphens.");
  if (!whole(input.quantity, 1)) return fail(400, "invalid_fields", "Quantity is a whole number of base units (g, ml or pieces), 1 or more.");
  if (input.costPaise !== undefined && input.costPaise !== null && !whole(input.costPaise)) return fail(400, "invalid_fields", "Cost is whole paise, or leave it empty if not known yet.");
  const receivedOn = typeof input.receivedOn === "string" && isCalendarDate(input.receivedOn) ? input.receivedOn : istDate();
  if (input.bestBefore != null && (typeof input.bestBefore !== "string" || !isCalendarDate(input.bestBefore))) return fail(400, "invalid_fields", "Best-before is a date (YYYY-MM-DD).");
  const reason = clean(input.reason, 300);
  if (!extra.goodsReceiptId && !reason) return fail(400, "reason_required", "Say where this stock came from (for example, opening count).");
  const [material] = await db.select().from(materials).where(eq(materials.code, code(input.materialCode))).limit(1);
  if (!material) return fail(404, "not_found", `No material with code ${String(input.materialCode)}.`);
  if (!material.active) return fail(409, "invalid_fields", `${material.name} is no longer in use.`);
  try {
    const [lot] = await db
      .insert(materialLots)
      .values({
        lotCode,
        materialId: material.id,
        supplierId: extra.supplierId ?? null,
        goodsReceiptId: extra.goodsReceiptId ?? null,
        purchaseOrderLineId: extra.purchaseOrderLineId ?? null,
        receivedQuantity: input.quantity as number,
        costPaise: (input.costPaise as number | null | undefined) ?? null,
        receivedOn,
        bestBefore: (input.bestBefore as string | null | undefined) ?? null,
        createdBy: actor.id,
      })
      .returning({ id: materialLots.id });
    await db.insert(materialMovements).values({ materialLotId: lot.id, kind: "receive", quantity: input.quantity as number, reason: reason ?? "Goods receipt", actorStaffId: actor.id });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "duplicate_lot", "That lot code is already recorded.");
    throw error;
  }
  if (!extra.goodsReceiptId) await audit(db, { actor, action: "material.received", entityType: "material_lot", entityId: lotCode, reason: reason ?? undefined, after: { material: material.code, quantity: input.quantity, costPaise: input.costPaise ?? null } });
  return { ok: true, lotCode };
}

/** Quality check on a material lot. The person who received it cannot release it (Super Admin excepted). */
export async function decideMaterialLot(db: Exec, actor: Staff, lotCode: string, input: { release?: unknown; note?: unknown }): Promise<{ ok: true; state: string } | Failure> {
  if (typeof input.release !== "boolean") return fail(400, "invalid_fields", "Say release true or false.");
  const note = clean(input.note, 500);
  if (!input.release && !note) return fail(400, "reason_required", "Say why the lot is rejected.");
  const [lot] = await db.select().from(materialLots).where(eq(materialLots.lotCode, code(lotCode))).limit(1);
  if (!lot) return fail(404, "not_found", "No material lot with that code.");
  if (lot.state !== "pending_qc") return fail(409, "wrong_state", `This lot is already ${lot.state.replace("_", " ")}.`);
  if (lot.createdBy === actor.id && !isSuperAdmin(actor)) return fail(403, "self_approval", "Someone other than the person who received it must check it.");
  const state = input.release ? "released" : "rejected";
  const updated = await db.update(materialLots).set({ state, qcBy: actor.id, qcAt: new Date(), qcNote: note }).where(and(eq(materialLots.id, lot.id), eq(materialLots.state, "pending_qc"))).returning({ id: materialLots.id });
  if (!updated.length) return fail(409, "wrong_state", "Someone checked this lot at the same moment.");
  await audit(db, { actor, action: `material_lot.${state}`, entityType: "material_lot", entityId: lot.lotCode, reason: note ?? undefined });
  return { ok: true, state };
}

/** Write off or correct a material lot, with a reason. */
export async function changeMaterialStock(db: Exec, actor: Staff, lotCode: string, input: { kind?: unknown; quantity?: unknown; reason?: unknown }): Promise<{ ok: true; onHand: number } | Failure> {
  if (input.kind !== "write_off" && input.kind !== "adjust") return fail(400, "invalid_fields", "Choose write-off or adjust.");
  if (!Number.isInteger(input.quantity) || input.quantity === 0) return fail(400, "invalid_fields", "Enter a whole number (not zero).");
  if (input.kind === "write_off" && (input.quantity as number) < 0) return fail(400, "invalid_fields", "Write off a positive quantity.");
  const reason = clean(input.reason, 300);
  if (!reason) return fail(400, "reason_required", "Say why the stock changed.");
  const delta = input.kind === "write_off" ? -(input.quantity as number) : (input.quantity as number);
  return db.transaction(async (tx) => {
    const [lot] = await tx.select({ id: materialLots.id, lotCode: materialLots.lotCode, onHand: lotOnHand }).from(materialLots).where(eq(materialLots.lotCode, code(lotCode))).for("update");
    if (!lot) return fail(404, "not_found", "No material lot with that code.");
    if (lot.onHand + delta < 0) return fail(409, "not_enough_stock", `Only ${lot.onHand} on hand.`);
    await tx.insert(materialMovements).values({ materialLotId: lot.id, kind: input.kind as "write_off", quantity: delta, reason, actorStaffId: actor.id });
    await audit(tx, { actor, action: `material_lot.${input.kind}`, entityType: "material_lot", entityId: lot.lotCode, reason, before: { onHand: lot.onHand }, after: { onHand: lot.onHand + delta } });
    return { ok: true as const, onHand: lot.onHand + delta };
  });
}

// ---------------------------------------------------------------- recipes (confidential)

async function productBySlug(db: Exec, slug: string) {
  const [row] = await db.select({ id: products.id, slug: products.slug }).from(products).where(eq(products.slug, slug.trim().toLowerCase())).limit(1);
  return row ?? null;
}

/** Save a new draft recipe version. Body: { yieldGrams, lines: [{ materialCode, quantity }], method?, note? } */
export async function saveRecipe(db: Exec, actor: Staff, slug: string, input: Record<string, unknown>): Promise<{ ok: true; version: number } | Failure> {
  const product = await productBySlug(db, slug);
  if (!product) return fail(404, "not_found", "No product with that address.");
  if (!whole(input.yieldGrams, 1)) return fail(400, "invalid_fields", "Enter the expected yield of one batch in grams.");
  const raw = Array.isArray(input.lines) ? (input.lines as Array<{ materialCode?: unknown; quantity?: unknown }>) : [];
  if (raw.length === 0 || raw.length > 60) return fail(400, "invalid_fields", "A recipe has 1 to 60 ingredient or packaging lines.");
  if (raw.some((line) => !whole(line.quantity, 1))) return fail(400, "invalid_fields", "Each line needs a whole quantity in the material's unit.");
  const codes = raw.map((line) => code(line.materialCode));
  if (new Set(codes).size !== codes.length) return fail(400, "invalid_fields", "List each material once.");
  const found = await db.select().from(materials).where(inArray(materials.code, codes));
  const missing = codes.filter((c) => !found.some((row) => row.code === c));
  if (missing.length) return fail(404, "not_found", `Unknown material: ${missing.join(", ")}.`);
  try {
    return await db.transaction(async (tx) => {
      const [{ latest }] = await tx.select({ latest: max(recipes.version) }).from(recipes).where(eq(recipes.productId, product.id));
      const version = (latest ?? 0) + 1;
      const [recipe] = await tx
        .insert(recipes)
        .values({ productId: product.id, version, yieldGrams: input.yieldGrams as number, method: clean(input.method, 4000), note: clean(input.note, 500), createdBy: actor.id })
        .returning({ id: recipes.id });
      await tx.insert(recipeLines).values(raw.map((line, index) => ({ recipeId: recipe.id, materialId: found.find((row) => row.code === codes[index])!.id, quantity: line.quantity as number })));
      // The audit log says a recipe changed, never the quantities.
      await audit(tx, { actor, action: "recipe.drafted", entityType: "recipe", entityId: `${product.slug}@${version}`, after: { lines: raw.length, yieldGrams: input.yieldGrams } });
      return { ok: true as const, version };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "conflict", "Someone saved a version at the same moment. Try again.");
    throw error;
  }
}

/** Approve a draft version (someone other than its author). The previous approved version is retired. */
export async function approveRecipe(db: Exec, actor: Staff, slug: string, version: unknown): Promise<{ ok: true } | Failure> {
  const product = await productBySlug(db, slug);
  if (!product || !Number.isInteger(version)) return fail(404, "not_found", "No such recipe version.");
  return db.transaction(async (tx) => {
    const [recipe] = await tx.select().from(recipes).where(and(eq(recipes.productId, product.id), eq(recipes.version, version as number))).for("update");
    if (!recipe) return fail(404, "not_found", "No such recipe version.");
    if (recipe.status !== "draft") return fail(409, "wrong_state", `This version is ${recipe.status}.`);
    if (recipe.createdBy === actor.id && !isSuperAdmin(actor)) return fail(403, "self_approval", "Someone other than the author must approve a recipe.");
    await tx.update(recipes).set({ status: "retired" }).where(and(eq(recipes.productId, product.id), eq(recipes.status, "approved")));
    await tx.update(recipes).set({ status: "approved", approvedBy: actor.id, approvedAt: new Date() }).where(eq(recipes.id, recipe.id));
    await audit(tx, { actor, action: "recipe.approved", entityType: "recipe", entityId: `${product.slug}@${recipe.version}` });
    return { ok: true as const };
  });
}

/** Recipes. Lines and method only for production.recipes; others see that a recipe exists and its status. */
export async function listRecipes(db: Exec, who: Pick<Staff, "permissions" | "roleKey">) {
  const rows = await db
    .select({ recipe: recipes, slug: products.slug, name: productRevisions.name })
    .from(recipes)
    .innerJoin(products, eq(products.id, recipes.productId))
    .leftJoin(productRevisions, and(eq(productRevisions.productId, products.id), eq(productRevisions.revision, sql`(select max(pr.revision) from product_revisions pr where pr.product_id = ${products.id})`)))
    .orderBy(asc(products.slug), desc(recipes.version));
  const secret = can(who, "production.recipes");
  const lines = secret && rows.length
    ? await db
        .select({ recipeId: recipeLines.recipeId, materialCode: materials.code, material: materials.name, unit: materials.unit, kind: materials.kind, quantity: recipeLines.quantity })
        .from(recipeLines)
        .innerJoin(materials, eq(materials.id, recipeLines.materialId))
        .where(inArray(recipeLines.recipeId, rows.map((row) => row.recipe.id)))
    : [];
  return rows.map(({ recipe, slug, name }) => ({
    slug,
    name,
    version: recipe.version,
    status: recipe.status,
    yieldGrams: recipe.yieldGrams,
    createdAt: recipe.createdAt,
    approvedAt: recipe.approvedAt,
    ...(secret ? { method: recipe.method, note: recipe.note, lines: lines.filter((line) => line.recipeId === recipe.id).map((line) => ({ materialCode: line.materialCode, material: line.material, unit: line.unit, kind: line.kind, quantity: line.quantity })) } : {}),
  }));
}

// ---------------------------------------------------------------- batches

const batchNumber = () => `PB-${istDate().replace(/-/g, "")}-${randomBytes(2).toString("hex").toUpperCase()}`;

/** Plan a batch of a pack from the product's approved recipe. Body: { sku, plannedPacks } */
export async function planBatch(db: Exec, actor: Staff, input: { sku?: unknown; plannedPacks?: unknown }): Promise<{ ok: true; number: string } | Failure> {
  if (typeof input.sku !== "string" || !whole(input.plannedPacks, 1) || (input.plannedPacks as number) > 100_000) return fail(400, "invalid_fields", "Choose a pack and a whole number of packs to make.");
  const [pack] = await db.select().from(variants).where(eq(variants.sku, code(input.sku))).limit(1);
  if (!pack) return fail(404, "not_found", "No pack with that SKU.");
  if (!pack.weightGrams) return fail(409, "invalid_fields", "Set this pack's weight before planning production.");
  const [recipe] = await db.select().from(recipes).where(and(eq(recipes.productId, pack.productId), eq(recipes.status, "approved"))).limit(1);
  if (!recipe) return fail(409, "no_recipe", "This product has no approved recipe yet. A recipe must be entered and approved before production.");
  const scaleMilli = Math.max(1, Math.round(((input.plannedPacks as number) * pack.weightGrams * 1000) / recipe.yieldGrams));
  const number = batchNumber();
  await db.insert(productionBatches).values({ number, recipeId: recipe.id, variantId: pack.id, plannedPacks: input.plannedPacks as number, scaleMilli, createdBy: actor.id });
  await audit(db, { actor, action: "batch.planned", entityType: "batch", entityId: number, after: { sku: pack.sku, plannedPacks: input.plannedPacks, recipeVersion: recipe.version } });
  return { ok: true, number };
}

async function loadBatch(db: Exec, number: string, lock = false) {
  const query = db.select().from(productionBatches).where(eq(productionBatches.number, code(number))).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  return row ?? null;
}

/** What a batch needs: each recipe line × scale, rounded up. */
async function requirements(db: Exec, batch: typeof productionBatches.$inferSelect) {
  const lines = await db.select({ materialId: recipeLines.materialId, quantity: recipeLines.quantity, code: materials.code, name: materials.name }).from(recipeLines).innerJoin(materials, eq(materials.id, recipeLines.materialId)).where(eq(recipeLines.recipeId, batch.recipeId));
  return lines.map((line) => ({ ...line, needed: Math.ceil((line.quantity * batch.scaleMilli) / 1000) }));
}

/** Start a batch: issue every material from released, in-date lots, earliest expiry first. All or nothing. */
export async function startBatch(db: Exec, actor: Staff, number: string, now = new Date()): Promise<{ ok: true } | Failure> {
  try {
    return await db.transaction(async (tx) => {
      const batch = await loadBatch(tx, number, true);
      if (!batch) return fail(404, "not_found", "No batch with that number.");
      if (batch.status !== "planned") return fail(409, "wrong_state", `This batch is ${batch.status.replace("_", " ")}.`);
      const [recipe] = await tx.select().from(recipes).where(eq(recipes.id, batch.recipeId)).limit(1);
      if (recipe.status !== "approved") return fail(409, "no_recipe", "The recipe this batch was planned on is no longer the approved version. Cancel and plan again.");
      const needs = await requirements(tx, batch);
      const today = istDate(now);
      const pool = await tx
        .select({ id: materialLots.id, lotCode: materialLots.lotCode, materialId: materialLots.materialId, costPaise: materialLots.costPaise, receivedQuantity: materialLots.receivedQuantity, onHand: lotOnHand })
        .from(materialLots)
        .where(and(inArray(materialLots.materialId, needs.map((need) => need.materialId)), eq(materialLots.state, "released"), or(isNull(materialLots.bestBefore), gte(materialLots.bestBefore, today))))
        .orderBy(asc(sql`coalesce(${materialLots.bestBefore}, '9999-12-31')`), asc(materialLots.receivedOn))
        .for("update");
      for (const need of needs) {
        let left = need.needed;
        for (const lot of pool) {
          if (left === 0) break;
          if (lot.materialId !== need.materialId || lot.onHand <= 0) continue;
          const take = Math.min(lot.onHand, left);
          lot.onHand -= take;
          left -= take;
          const cost = lot.costPaise == null ? null : Math.round((lot.costPaise * take) / lot.receivedQuantity);
          await tx.insert(materialMovements).values({ materialLotId: lot.id, kind: "issue", quantity: -take, batchId: batch.id, reason: `Batch ${batch.number}`, actorStaffId: actor.id, at: now });
          await tx.insert(batchMaterials).values({ batchId: batch.id, materialLotId: lot.id, quantity: take, costPaise: cost });
        }
        if (left > 0) throw new Abort(fail(409, "not_enough_stock", `Not enough released, in-date ${need.name}: short by ${left}.`));
      }
      await tx.update(productionBatches).set({ status: "in_progress", startedBy: actor.id, startedAt: now }).where(eq(productionBatches.id, batch.id));
      await audit(tx, { actor, action: "batch.started", entityType: "batch", entityId: batch.number });
      return { ok: true as const };
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure;
    throw error;
  }
}

/**
 * Finish a batch. Body: { packsMade, lotCode, bestBefore, packedOn?, labourPaise?, overheadPaise? }.
 * Creates the finished lot as unreleased; quality must release it.
 */
export async function completeBatch(db: Exec, actor: Staff, number: string, input: Record<string, unknown>, now = new Date()): Promise<{ ok: true; lotCode: string; costComplete: boolean; unitCostPaise: number | null } | Failure> {
  if (!whole(input.packsMade)) return fail(400, "invalid_fields", "Enter the number of good packs made (0 or more).");
  const lotCode = code(input.lotCode);
  if (!/^[A-Z0-9][A-Z0-9-]{1,39}$/.test(lotCode)) return fail(400, "invalid_fields", "Give the finished lot a code (letters, digits, hyphens).");
  if (typeof input.bestBefore !== "string" || !isCalendarDate(input.bestBefore)) return fail(400, "invalid_fields", "Enter the best-before date printed on the packs.");
  if (input.packedOn != null && !isCalendarDate(input.packedOn)) return fail(400, "invalid_fields", "Packed-on must be a date (YYYY-MM-DD).");
  const dateProblem = lotDateProblem((input.packedOn as string | null | undefined) ?? istDate(now), input.bestBefore, istDate(now));
  if (dateProblem) return fail(400, "invalid_dates", dateProblem);
  for (const key of ["labourPaise", "overheadPaise"] as const) {
    if (input[key] !== undefined && input[key] !== null && !whole(input[key])) return fail(400, "invalid_fields", "Labour and overhead are whole paise, or leave them empty if not known.");
  }
  try {
    return await db.transaction(async (tx) => {
      const batch = await loadBatch(tx, number, true);
      if (!batch) return fail(404, "not_found", "No batch with that number.");
      if (batch.status !== "in_progress") return fail(409, "wrong_state", "Only a batch in progress can be completed.");
      const [pack] = await tx.select().from(variants).where(eq(variants.id, batch.variantId)).limit(1);
      const [recipe] = await tx.select().from(recipes).where(eq(recipes.id, batch.recipeId)).limit(1);
      const used = await tx.select().from(batchMaterials).where(eq(batchMaterials.batchId, batch.id));
      const packsMade = input.packsMade as number;
      const outputGrams = packsMade * (pack.weightGrams ?? 0);
      const expectedGrams = Math.round((recipe.yieldGrams * batch.scaleMilli) / 1000);
      const lossGrams = Math.max(0, expectedGrams - outputGrams);
      const materialCost = used.some((row) => row.costPaise == null) ? null : used.reduce((sum, row) => sum + (row.costPaise ?? 0), 0);
      const labour = (input.labourPaise as number | null | undefined) ?? null;
      const overhead = (input.overheadPaise as number | null | undefined) ?? null;
      const costComplete = materialCost !== null && labour !== null && overhead !== null;
      const known = (materialCost ?? 0) + (labour ?? 0) + (overhead ?? 0);
      const unitCostPaise = packsMade > 0 && materialCost !== null ? Math.round(known / packsMade) : null;
      let lotId: string | null = null;
      if (packsMade > 0) {
        const [lot] = await tx
          .insert(lots)
          .values({ lotCode, variantId: pack.id, packedOn: typeof input.packedOn === "string" && isCalendarDate(input.packedOn) ? input.packedOn : istDate(now), bestBefore: input.bestBefore as string })
          .returning({ id: lots.id });
        lotId = lot.id;
        await tx.insert(stockMovements).values({ lotId: lot.id, kind: "receive", quantity: packsMade, batchId: batch.id, reason: `Batch ${batch.number}`, actorStaffId: actor.id, at: now });
      }
      await tx
        .update(productionBatches)
        .set({ status: "awaiting_qc", lotId, packsMade, outputGrams, lossGrams, materialCostPaise: materialCost, labourPaise: labour, overheadPaise: overhead, costComplete, unitCostPaise, completedBy: actor.id, completedAt: now })
        .where(eq(productionBatches.id, batch.id));
      await audit(tx, { actor, action: "batch.completed", entityType: "batch", entityId: batch.number, after: { packsMade, lossGrams, lotCode: packsMade > 0 ? lotCode : null, costComplete } });
      return { ok: true as const, lotCode, costComplete, unitCostPaise };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(409, "duplicate_lot", "That lot code is already recorded.");
    throw error;
  }
}

/** Quality decision on a finished batch. Never automatic; not by the person who completed it (Super Admin excepted). */
export async function decideBatch(db: Exec, actor: Staff, number: string, input: { release?: unknown; note?: unknown }): Promise<{ ok: true; status: string } | Failure> {
  if (typeof input.release !== "boolean") return fail(400, "invalid_fields", "Say release true or false.");
  const note = clean(input.note, 500);
  if (!input.release && !note) return fail(400, "reason_required", "Say why the batch is rejected.");
  return db.transaction(async (tx) => {
    const batch = await loadBatch(tx, number, true);
    if (!batch) return fail(404, "not_found", "No batch with that number.");
    if (batch.status !== "awaiting_qc") return fail(409, "wrong_state", "Only a completed batch awaiting quality can be released or rejected.");
    if (batch.completedBy === actor.id && !isSuperAdmin(actor)) return fail(403, "self_approval", "Someone other than the person who completed the batch must release it.");
    const status = input.release ? "released" : "rejected";
    if (batch.lotId) {
      if (input.release) await tx.update(lots).set({ state: "released", holdReason: null }).where(eq(lots.id, batch.lotId));
      else {
        const [{ onHand }] = await tx.select({ onHand: sql<number>`coalesce(sum(${stockMovements.quantity}), 0)::int` }).from(stockMovements).where(eq(stockMovements.lotId, batch.lotId));
        if (onHand > 0) await tx.insert(stockMovements).values({ lotId: batch.lotId, kind: "write_off", quantity: -onHand, batchId: batch.id, reason: `Batch rejected: ${note}`, actorStaffId: actor.id });
        await tx.update(lots).set({ state: "written_off", holdReason: note }).where(eq(lots.id, batch.lotId));
      }
    }
    await tx.update(productionBatches).set({ status, qcBy: actor.id, qcAt: new Date(), qcNote: note }).where(eq(productionBatches.id, batch.id));
    await audit(tx, { actor, action: `batch.${status}`, entityType: "batch", entityId: batch.number, reason: note ?? undefined });
    return { ok: true as const, status };
  });
}

/** Cancel a planned batch, or one in progress (its unused materials go back to their lots). */
export async function cancelBatch(db: Exec, actor: Staff, number: string, reason: unknown): Promise<{ ok: true } | Failure> {
  const why = clean(reason, 300);
  if (!why) return fail(400, "reason_required", "Say why the batch is cancelled.");
  return db.transaction(async (tx) => {
    const batch = await loadBatch(tx, number, true);
    if (!batch) return fail(404, "not_found", "No batch with that number.");
    if (batch.status !== "planned" && batch.status !== "in_progress") return fail(409, "wrong_state", "Only a planned or running batch can be cancelled.");
    if (batch.status === "in_progress") {
      for (const row of await tx.select().from(batchMaterials).where(eq(batchMaterials.batchId, batch.id))) {
        await tx.insert(materialMovements).values({ materialLotId: row.materialLotId, kind: "return", quantity: row.quantity, batchId: batch.id, reason: `Batch ${batch.number} cancelled: ${why}`, actorStaffId: actor.id });
      }
    }
    await tx.update(productionBatches).set({ status: "cancelled", qcNote: why }).where(eq(productionBatches.id, batch.id));
    await audit(tx, { actor, action: "batch.cancelled", entityType: "batch", entityId: batch.number, reason: why });
    return { ok: true as const };
  });
}

/** Batches, newest first. Material quantities only with production.recipes (they reveal the recipe); costs only with costs.view. */
export async function listBatches(db: Exec, who: Pick<Staff, "id" | "permissions" | "roleKey">, limit = 200) {
  const rows = await db
    .select({ batch: productionBatches, sku: variants.sku, lotCode: lots.lotCode, recipeVersion: recipes.version })
    .from(productionBatches)
    .innerJoin(variants, eq(variants.id, productionBatches.variantId))
    .innerJoin(recipes, eq(recipes.id, productionBatches.recipeId))
    .leftJoin(lots, eq(lots.id, productionBatches.lotId))
    .orderBy(desc(productionBatches.createdAt))
    .limit(limit);
  const secret = can(who, "production.recipes");
  const showCost = can(who, "costs.view");
  const used = secret && rows.length
    ? await db
        .select({ batchId: batchMaterials.batchId, lotCode: materialLots.lotCode, material: materials.name, unit: materials.unit, quantity: batchMaterials.quantity })
        .from(batchMaterials)
        .innerJoin(materialLots, eq(materialLots.id, batchMaterials.materialLotId))
        .innerJoin(materials, eq(materials.id, materialLots.materialId))
        .where(inArray(batchMaterials.batchId, rows.map((row) => row.batch.id)))
    : [];
  return rows.map(({ batch, sku, lotCode, recipeVersion }) => ({
    number: batch.number,
    sku,
    recipeVersion,
    status: batch.status,
    plannedPacks: batch.plannedPacks,
    packsMade: batch.packsMade,
    lossGrams: batch.lossGrams,
    lotCode,
    createdAt: batch.createdAt,
    completedAt: batch.completedAt,
    qcNote: batch.qcNote,
    canRelease: batch.status === "awaiting_qc" && can(who, "production.approve") && (batch.completedBy !== who.id || isSuperAdmin(who)),
    ...(showCost
      ? { materialCostPaise: batch.materialCostPaise, labourPaise: batch.labourPaise, overheadPaise: batch.overheadPaise, costComplete: batch.costComplete, unitCostPaise: batch.unitCostPaise }
      : {}),
    ...(secret ? { materials: used.filter((row) => row.batchId === batch.id).map((row) => ({ lotCode: row.lotCode, material: row.material, unit: row.unit, quantity: row.quantity })) } : {}),
  }));
}

/** What a planned batch will need, against usable stock (production.recipes only: it reveals the recipe). */
export async function batchNeeds(db: Exec, number: string, now = new Date()) {
  const batch = await loadBatch(db, number);
  if (!batch) return null;
  const needs = await requirements(db, batch);
  const today = istDate(now);
  const stock = await db
    .select({ materialId: materialLots.materialId, onHand: lotOnHand })
    .from(materialLots)
    .where(and(inArray(materialLots.materialId, needs.length ? needs.map((need) => need.materialId) : ["00000000-0000-0000-0000-000000000000"]), eq(materialLots.state, "released"), or(isNull(materialLots.bestBefore), gte(materialLots.bestBefore, today))));
  return needs.map((need) => {
    const usable = stock.filter((row) => row.materialId === need.materialId).reduce((sum, row) => sum + row.onHand, 0);
    return { materialCode: need.code, material: need.name, needed: need.needed, usable, short: Math.max(0, need.needed - usable) };
  });
}
