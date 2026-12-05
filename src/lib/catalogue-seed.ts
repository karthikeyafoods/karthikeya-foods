/**
 * First-batch catalogue from the sign-off: 12 draft 100 g podis (Palli Karam
 * at ₹139.00 MRP from its label, the rest pending) and the two trial pickles,
 * all as drafts. Prices arrive as draft revisions for the owner to publish.
 */
import { catalogue } from "./catalogue";
import { importCatalogue } from "./catalogue-store";
import type { Db } from "./db";

export function firstBatchRows() {
  return catalogue.map((item) => ({
    sku: item.sku,
    slug: item.slug,
    name: item.name,
    category: item.category,
    weightGrams: item.weightGrams,
    plannedPacks: item.plannedPacks,
    aliases: item.aliases,
    allergens: item.allergens,
    ingredients: item.ingredients,
    storage: item.storage,
    mrpPaise: item.mrpPaise,
    sellingPricePaise: item.sellingPricePaise,
    tradeRatePaise: item.tradeRatePaise,
  }));
}

/** Safe to run more than once: SKUs already present are left alone. */
export async function seedCatalogue(db: Db) {
  return importCatalogue(db, null, firstBatchRows(), { dryRun: false });
}
