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

  it("has 12 draft 100 g podis; the 10 launch podis are planned at 20 packs each (200 packs, 20 kg)", () => {
    // Owner brief (Dec 2026) replaces the sign-off's 12 × 20 = 240 plan.
    expect(podis).toHaveLength(FIRST_BATCH.podiVariants);
    for (const podi of podis) {
      expect(podi.weightGrams).toBe(100);
      expect(podi.publishState).toBe("draft");
    }
    const launch = podis.filter((item) => item.plannedPacks != null);
    expect(launch.map((item) => item.sku).sort()).toEqual(
      ["KF-COCONUT-100", "KF-HORSE-100", "KF-IDLI-100", "KF-KANDI-100", "KF-KARI-100", "KF-MORINGA-100", "KF-NUVVULA-100", "KF-PALLI-100", "KF-PESARA-100", "KF-USIRI-100"],
    );
    expect(launch.every((item) => item.plannedPacks === 20)).toBe(true);
    const packs = launch.reduce((sum, item) => sum + (item.plannedPacks ?? 0), 0);
    expect(packs).toBe(FIRST_BATCH.totalPacks);
    expect(packs).toBe(200);
    expect(launch.reduce((sum, item) => sum + (item.plannedPacks ?? 0) * (item.weightGrams ?? 0), 0)).toBe(20_000);
    // Avasagingala and Kakarakaya Karam stay as unpublished drafts, outside the launch batch.
    for (const sku of ["KF-AVASA-100", "KF-KAKARA-100"]) {
      expect(podis.find((item) => item.sku === sku)).toMatchObject({ publishState: "draft", plannedPacks: null });
    }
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
