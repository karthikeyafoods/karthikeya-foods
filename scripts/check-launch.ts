/** Read-only preflight against an existing database. No migrations, stock writes or external requests. */
import { eq } from "drizzle-orm";
import { CONTENT_PAGES, isOwnerPlaceholder } from "../src/content/pages";
import { staffCatalogue, getPublicProduct } from "../src/lib/catalogue-store";
import { openDatabase } from "../src/lib/db";
import { serviceablePins, variants } from "../src/lib/db/schema";
import { env } from "../src/lib/env";
import { health } from "../src/lib/ops";
import { printedPrices } from "../src/lib/printed-prices";
import { availableUnits } from "../src/lib/store/inventory";

async function check() {
  const cfg=env();
  if (!process.env.DATABASE_URL) throw Error("Select a target database explicitly.");
  const h=openDatabase(cfg.databaseUrl);
  const pending: string[]=[];
  try {
    const db=h.db;
    const status=await health(db);
    console.log("Environment",cfg.appEnv,"Database",status.checks.migrations.state);
    if(status.status!=="ok") pending.push("Review the detailed health check.");
    if(status.checks.payments!=="razorpay") pending.push("Configure the payment gateway.");
    if(status.checks.email!=="resend") pending.push("Configure the verified sending domain.");
    if(!cfg.cronSecret) pending.push("Configure scheduled jobs.");
    if(cfg.appEnv!=="production") pending.push("This is not a production verification.");
    if(cfg.appEnv==="production" && !["https://karthikeyafoods.com","https://www.karthikeyafoods.com"].includes(cfg.siteUrl)) pending.push("Verify the production origin.");
    const pins=await db.select({fee:serviceablePins.feePaise}).from(serviceablePins).where(eq(serviceablePins.active,true));
    if(!pins.length) pending.push("No active courier PINs.");
    if(pins.some(p=>p.fee===0)) pending.push("Confirm that all zero delivery fees are intentional.");
    for(const page of Object.values(CONTENT_PAGES)){
      if(!page.approved || page.sections.some(s=>s.paragraphs?.some(isOwnerPlaceholder))) pending.push("Review page /"+page.slug);
    }
    const rows=await staffCatalogue(db,false);
    const ids=await db.select({id:variants.id,sku:variants.sku}).from(variants);
    const stock=await availableUnits(db,ids.map(v=>v.id));
    for(const [sku,mrp] of printedPrices) {
      const row=rows.find(r=>r.packs.some(p=>p.sku===sku));
      const pack=row?.packs.find(p=>p.sku===sku);
      const id=ids.find(v=>v.sku===sku)?.id;
      if(!row || !pack || !id){pending.push(sku+" missing");continue;}
      const product=await getPublicProduct(db,row.slug);
      const gaps=[];
      if(!product || !pack.availableOnline)gaps.push("listing");
      if(!product?.images.length)gaps.push("pack photo");
      if(pack.weightGrams!==100 || pack.livePrice?.mrpPaise!==mrp || pack.livePrice.sellingPricePaise!==mrp)gaps.push("published price or weight");
      if(pack.taxRateBasisPoints==null || !pack.hsnCode?.trim())gaps.push("GST/HSN");
      if(!stock.get(id))gaps.push("released stock");
      if(gaps.length)pending.push(sku+" — "+gaps.join(", "));
    }
    pending.forEach(s=>console.log("CHECK",s));
    console.log("Manual checks still needed for shipping coverage, refunds, inbox delivery, HTTPS, backups and rollback.");
    if(pending.length)process.exitCode=2;
  } finally {await h.close();}
}
check().catch(()=>{console.error("Preflight unavailable. Check the environment, connection and migrations privately.");process.exitCode=1;});
