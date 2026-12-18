import { expect, it } from "vitest";
import { firstBatchRows } from "@/lib/catalogue-seed";
import { checkPin, savePins } from "@/lib/store/delivery";
import { freshDb } from "./helpers";
import { readyStore } from "./store-fixture";

it("prepares exactly the ten printed prices, leaving four future packs unpriced", () => {
  const rows = firstBatchRows();
  const prices = rows.filter(row => row.sellingPricePaise !== null);
  expect(prices).toHaveLength(10);
  expect(prices.every(row => row.weightGrams === 100 && row.sellingPricePaise === row.mrpPaise && row.plannedPacks === 20)).toBe(true);
  expect(prices.reduce((sum,row) => sum + row.mrpPaise!, 0)).toBe(138000);
  expect(rows.filter(row => row.sellingPricePaise === null)).toHaveLength(4);
});

it("never treats a missing or invalid fee as free delivery", async () => {
  const h=await freshDb();
  try {
    const {owner}=await readyStore(h.db);
    for(const feePaise of [undefined,null,"",NaN,-1,1.25,2147483648]) {
      expect(await savePins(h.db,owner,[{pin:"500001", feePaise:0},{pin:"530048",feePaise}])).toMatchObject({ok:false});
    }
    expect(await checkPin(h.db,"500001")).toMatchObject({feePaise:4000});
    expect(await checkPin(h.db,"530048")).toMatchObject({status:"unserviceable"});
    expect(await savePins(h.db,owner,[{pin:"530048",feePaise:0}])).toMatchObject({ok:true});
    expect(await checkPin(h.db,"530048")).toMatchObject({status:"serviceable",feePaise:0,etaDays:null});
  } finally {await h.close();}
});
