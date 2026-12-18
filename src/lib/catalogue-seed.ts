/**
 * Ten launch podis with their printed MRP, two reserve podis and two trial pickles,
 * all as drafts. Prices arrive as draft revisions for the owner to publish.
 */
import { printedPrices } from "./printed-prices";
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
    shelfLifeDays: item.shelfLifeDays,
    mrpPaise: printedPrices.get(item.sku) ?? item.mrpPaise,
    sellingPricePaise: printedPrices.get(item.sku) ?? item.sellingPricePaise,
    tradeRatePaise: item.tradeRatePaise,
  }));
}

/** Safe to run more than once: SKUs already present are left alone. */
export async function seedCatalogue(db: Db) {
  return importCatalogue(db, null, firstBatchRows(), { dryRun: false });
}
