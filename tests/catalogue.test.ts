import { describe, expect, it } from "vitest";
import {
  FIRST_BATCH,
  PALLI_KARAM_MRP_PAISE,
  assertPricePair,
  catalogue,
  listPublicVariants,
  matchesQuery,
} from "@/lib/catalogue";
import { formatAov, formatInr } from "@/lib/money";

describe("first-batch catalogue", () => {
  const podis = catalogue.filter((item) => item.category === "podi");

  it("has 12 draft 100 g podis planned at 20 packs each", () => {
    expect(podis).toHaveLength(FIRST_BATCH.podiVariants);
    for (const podi of podis) {
      expect(podi.weightGrams).toBe(100);
      expect(podi.publishState).toBe("draft");
      expect(podi.plannedPacks).toBe(20);
    }
    expect(podis.length * FIRST_BATCH.packsPerFlavour).toBe(240);
  });

  it("records Palli Karam at 13,900 paise MRP with a peanut allergen; others stay pending", () => {
    const palli = podis.find((item) => item.sku === "KF-PALLI-100");
    expect(palli?.mrpPaise).toBe(PALLI_KARAM_MRP_PAISE);
    expect(palli?.allergens).toContain("peanuts");
    expect(formatInr(palli?.mrpPaise)).toBe("₹139.00");
    expect(podis.filter((item) => item.mrpPaise == null)).toHaveLength(11);
  });

  it("keeps trial pickles unpublished and nothing public before release", () => {
    expect(catalogue.filter((item) => item.category === "pickle").every((item) => item.publishState === "draft")).toBe(true);
    expect(listPublicVariants()).toEqual([]);
  });

  it("refuses a selling price above MRP or without one", () => {
    expect(() => assertPricePair(13_900, 14_000)).toThrow(/exceed/);
    expect(() => assertPricePair(null, 100)).toThrow(/MRP is required/);
    expect(() => assertPricePair(13_900, 13_900)).not.toThrow();
  });

  it("finds products by search aliases", () => {
    const names = (q: string) => catalogue.filter((item) => matchesQuery(item, q)).map((item) => item.name);
    expect(names("karam")).toContain("Palli Karam Podi");
    expect(names("pachadi")).toEqual(["Mango Mustard", "Lemon Chilli"]);
    expect(names("uragaya")).toEqual(["Mango Mustard", "Lemon Chilli"]);
  });

  it("shows a dash for AOV with no paid orders", () => {
    expect(formatAov(null)).toBe("—");
  });
});

// The worked finance example now runs against the database in tests/finance.test.ts.
