/**
 * Apply the launch plan to an existing database: 10 podis planned at 20
 * packs of 100 g (200 packs, 20 kg); Avasagingala and Kakarakaya Karam held
 * back. It changes ONLY the planning column (planned packs). It never creates
 * stock, publishes, prices or renames anything.
 *
 *   npm run catalogue:launch-plan            # preview, changes nothing
 *   npm run catalogue:launch-plan -- --apply # write the planning numbers
 */
import { eq, inArray } from "drizzle-orm";
import { parseArgs } from "node:util";
import { audit } from "../src/lib/audit";
import { catalogue, FIRST_BATCH } from "../src/lib/catalogue";
import { openDatabase } from "../src/lib/db";
import { products, variants } from "../src/lib/db/schema";
import { env } from "../src/lib/env";

async function main() {
  const { values } = parseArgs({ options: { apply: { type: "boolean", default: false } } });
  const plan = new Map(catalogue.filter((item) => item.category === "podi").map((item) => [item.sku, item.plannedPacks]));
  const handle = openDatabase(env().databaseUrl);
  await handle.migrate();
  const rows = await handle.db
    .select({ id: variants.id, sku: variants.sku, plannedPacks: variants.plannedPacks, slug: products.slug, state: products.publishState })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(inArray(variants.sku, [...plan.keys()]));
  const changes = rows.filter((row) => row.plannedPacks !== plan.get(row.sku));
  const missing = [...plan.keys()].filter((sku) => !rows.some((row) => row.sku === sku));
  for (const row of changes) console.log(`${row.sku}: planned packs ${row.plannedPacks ?? "none"} → ${plan.get(row.sku) ?? "none"}`);
  if (missing.length) console.log(`Not in this database (run the catalogue seed first): ${missing.join(", ")}`);
  for (const row of rows.filter((item) => (FIRST_BATCH.heldBack as readonly string[]).includes(item.sku) && item.state === "published")) {
    console.log(`WARNING: ${row.slug} is published but is held back from launch. Unpublish it in Staff → Products if that is intended.`);
  }
  const total = [...plan.values()].reduce<number>((sum, packs) => sum + (packs ?? 0), 0);
  console.log(`Launch plan: ${total} packs, ${(total * FIRST_BATCH.packGrams) / 1000} kg. Planning only; no stock is created.`);
  if (!values.apply) {
    console.log(changes.length ? "Preview only. Run again with --apply to write these planning numbers." : "Nothing to change.");
  } else if (changes.length) {
    await handle.db.transaction(async (tx) => {
      for (const row of changes) await tx.update(variants).set({ plannedPacks: plan.get(row.sku) ?? null }).where(eq(variants.id, row.id));
      await audit(tx, {
        actor: null,
        action: "catalogue.launch_plan_applied",
        entityType: "catalogue",
        reason: "Owner launch plan: 10 podis × 20 packs",
        after: { changes: changes.map((row) => ({ sku: row.sku, from: row.plannedPacks, to: plan.get(row.sku) ?? null })) },
      });
    });
    console.log(`Updated ${changes.length} pack(s).`);
  }
  await handle.close();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
