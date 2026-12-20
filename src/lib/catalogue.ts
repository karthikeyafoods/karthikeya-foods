import { PODI_SHELF_LIFE_DAYS, PODI_STORAGE } from "./business";

export type Category = "podi" | "pickle";
export type PublishState = "draft" | "published";

export type Variant = {
  sku: string;
  slug: string;
  name: string;
  category: Category;
  aliases: string[];
  weightGrams: number | null;
  mrpPaise: number | null;
  sellingPricePaise: number | null;
  tradeRatePaise: number | null;
  allergens: string[];
  ingredients: string | null;
  storage: string | null;
  shelfLifeDays: number | null;
  publishState: PublishState;
  plannedPacks: number | null;
};

/** Fields a customer response is allowed to carry. Trade rates are absent on purpose. */
export type PublicVariant = {
  sku: string;
  slug: string;
  name: string;
  category: Category;
  weightGrams: number | null;
  mrpPaise: number | null;
  sellingPricePaise: number | null;
  allergens: string[];
  ingredients: string | null;
  storage: string | null;
};

export const PALLI_KARAM_MRP_PAISE = 13_900;

/**
 * Launch plan (owner brief, December 2026): 10 podis × 20 packs of 100 g =
 * 200 packs, 20 kg. PLANNING ONLY: these numbers never create stock; stock
 * exists only when a released lot is received (Inventory).
 * Avasagingala and Kakarakaya Karam stay in the catalogue as unpublished
 * drafts and are not in the launch batch.
 */
export const FIRST_BATCH = {
  podiVariants: 12,
  launchProducts: 10,
  packsPerFlavour: 20,
  packGrams: 100,
  totalPacks: 200,
  totalGrams: 20_000,
  heldBack: ["KF-AVASA-100", "KF-KAKARA-100"],
} as const;

export function assertPricePair(
  mrpPaise: number | null,
  sellingPricePaise: number | null,
): void {
  if (sellingPricePaise == null) return;
  if (!Number.isInteger(sellingPricePaise) || sellingPricePaise < 0) {
    throw new Error("Selling price must be a non-negative integer number of paise.");
  }
  if (mrpPaise == null || !Number.isInteger(mrpPaise)) {
    throw new Error("An MRP is required before a selling price can be stored.");
  }
  if (sellingPricePaise > mrpPaise) {
    throw new Error("Selling price cannot exceed the pack MRP.");
  }
}

function variant(input: Variant): Variant {
  assertPricePair(input.mrpPaise, input.sellingPricePaise);
  return input;
}

/**
 * Podi ingredients, heaviest first, confirmed by the owner (Dec 2026): groundnut oil in every podi,
 * no asafoetida (hing), no preservatives. Groundnut oil means every podi declares peanuts.
 */
export const PODI_LABELS: Record<string, { ingredients: string; allergens: string[] }> = {
  "KF-PALLI-100": { ingredients: "Roasted peanuts, dry red chillies, garlic, cumin, groundnut oil, salt", allergens: ["peanuts"] },
  "KF-HORSE-100": { ingredients: "Horse gram, dry red chillies, cumin, garlic, curry leaves, groundnut oil, salt", allergens: ["peanuts"] },
  "KF-IDLI-100": { ingredients: "Bengal gram (chana dal), black gram (urad dal), dry red chillies, garlic, cumin, groundnut oil, salt", allergens: ["peanuts"] },
  "KF-COCONUT-100": { ingredients: "Dry coconut, roasted gram (putnalu), dry red chillies, garlic, cumin, groundnut oil, salt", allergens: ["peanuts"] },
  "KF-KARI-100": { ingredients: "Curry leaves, Bengal gram, black gram, dry red chillies, garlic, tamarind, cumin, groundnut oil, salt", allergens: ["peanuts"] },
  "KF-MORINGA-100": { ingredients: "Moringa leaves, Bengal gram, black gram, dry red chillies, garlic, cumin, groundnut oil, salt", allergens: ["peanuts"] },
  "KF-NUVVULA-100": { ingredients: "Sesame seeds, dry red chillies, garlic, cumin, groundnut oil, salt", allergens: ["sesame", "peanuts"] },
  "KF-USIRI-100": { ingredients: "Amla (Indian gooseberry), dry red chillies, fenugreek, mustard, groundnut oil, salt", allergens: ["peanuts"] },
  "KF-KANDI-100": { ingredients: "Toor dal, Bengal gram, dry red chillies, cumin, garlic, groundnut oil, salt", allergens: ["peanuts"] },
  "KF-AVASA-100": { ingredients: "Flax seeds, dry red chillies, garlic, cumin, groundnut oil, salt", allergens: ["peanuts"] },
  "KF-PESARA-100": { ingredients: "Green gram (moong dal), dry red chillies, cumin, garlic, groundnut oil, salt", allergens: ["peanuts"] },
  "KF-KAKARA-100": { ingredients: "Dried bitter gourd, Bengal gram, black gram, dry red chillies, garlic, tamarind, cumin, groundnut oil, salt", allergens: ["peanuts"] },
};

const pendingPodi = (
  input: Pick<Variant, "sku" | "slug" | "name" | "aliases">,
): Variant =>
  variant({
    ...input,
    plannedPacks: (FIRST_BATCH.heldBack as readonly string[]).includes(input.sku) ? null : FIRST_BATCH.packsPerFlavour,
    category: "podi",
    weightGrams: 100,
    mrpPaise: null,
    sellingPricePaise: null,
    tradeRatePaise: null,
    allergens: PODI_LABELS[input.sku].allergens,
    ingredients: PODI_LABELS[input.sku].ingredients,
    storage: PODI_STORAGE,
    shelfLifeDays: PODI_SHELF_LIFE_DAYS,
    publishState: "draft",
  });

export const catalogue: readonly Variant[] = [
  variant({
    sku: "KF-PALLI-100",
    slug: "palli-karam-podi",
    name: "Palli Karam Podi",
    category: "podi",
    aliases: ["karam", "peanut"],
    weightGrams: 100,
    mrpPaise: PALLI_KARAM_MRP_PAISE,
    sellingPricePaise: null,
    tradeRatePaise: null,
    allergens: PODI_LABELS["KF-PALLI-100"].allergens,
    ingredients: PODI_LABELS["KF-PALLI-100"].ingredients,
    storage: PODI_STORAGE,
    shelfLifeDays: PODI_SHELF_LIFE_DAYS,
    publishState: "draft",
    plannedPacks: FIRST_BATCH.packsPerFlavour,
  }),
  pendingPodi({
    sku: "KF-HORSE-100",
    slug: "horse-gram-podi",
    name: "Horse Gram Podi",
    aliases: ["ulava"],
  }),
  pendingPodi({
    sku: "KF-IDLI-100",
    slug: "idli-karam-podi",
    name: "Idli Karam Podi",
    aliases: ["karam"],
  }),
  pendingPodi({
    sku: "KF-COCONUT-100",
    slug: "coconut-karam",
    name: "Coconut Putnalu Podi",
    aliases: ["karam", "kobbari"],
  }),
  pendingPodi({
    sku: "KF-KARI-100",
    slug: "karivepaku-karam",
    name: "Karivepaku Karam",
    aliases: ["karam", "curry leaf"],
  }),
  pendingPodi({
    sku: "KF-MORINGA-100",
    slug: "moringa-podi",
    name: "Moringa Podi",
    aliases: ["munagaku"],
  }),
  pendingPodi({
    sku: "KF-NUVVULA-100",
    slug: "nuvvula-karam",
    name: "Nuvvula Karam",
    aliases: ["karam", "sesame"],
  }),
  pendingPodi({
    sku: "KF-USIRI-100",
    slug: "usiri-podi",
    name: "Usiri Karam Podi",
    aliases: ["amla"],
  }),
  pendingPodi({
    sku: "KF-KANDI-100",
    slug: "kandi-podi",
    name: "Kandi Podi",
    aliases: ["toor"],
  }),
  pendingPodi({
    sku: "KF-AVASA-100",
    slug: "avasagingala-podi",
    name: "Avasagingala Podi",
    aliases: ["flax"],
  }),
  pendingPodi({
    sku: "KF-PESARA-100",
    slug: "pesara-podi",
    name: "Pesara Podi",
    aliases: ["moong"],
  }),
  pendingPodi({
    sku: "KF-KAKARA-100",
    slug: "kakarakaya-karam-podi",
    name: "Kakarakaya Karam Podi",
    aliases: ["karam", "bitter gourd"],
  }),
  variant({
    sku: "KF-PICKLE-MANGO",
    slug: "mango-mustard",
    name: "Mango Mustard",
    category: "pickle",
    aliases: ["pachadi", "uragaya"],
    weightGrams: null,
    mrpPaise: null,
    sellingPricePaise: null,
    tradeRatePaise: null,
    allergens: [],
    ingredients: null,
    storage: "Refrigerated trial. Storage instructions are not approved.",
    shelfLifeDays: null,
    publishState: "draft",
    plannedPacks: null,
  }),
  variant({
    sku: "KF-PICKLE-LEMON",
    slug: "lemon-chilli",
    name: "Lemon Chilli",
    category: "pickle",
    aliases: ["pachadi", "uragaya"],
    weightGrams: null,
    mrpPaise: null,
    sellingPricePaise: null,
    tradeRatePaise: null,
    allergens: [],
    ingredients: null,
    storage: "Refrigerated trial. Storage instructions are not approved.",
    shelfLifeDays: null,
    publishState: "draft",
    plannedPacks: null,
  }),
];

export function findVariant(skuOrSlug: string): Variant | undefined {
  return catalogue.find((item) => item.sku === skuOrSlug || item.slug === skuOrSlug);
}

export function toPublicVariant(item: Variant): PublicVariant | null {
  if (item.publishState !== "published") return null;
  return {
    sku: item.sku,
    slug: item.slug,
    name: item.name,
    category: item.category,
    weightGrams: item.weightGrams,
    mrpPaise: item.mrpPaise,
    sellingPricePaise: item.sellingPricePaise,
    allergens: item.allergens,
    ingredients: item.ingredients,
    storage: item.storage,
  };
}

export function listPublicVariants(category?: Category): PublicVariant[] {
  return catalogue.flatMap((item) => {
    const published = toPublicVariant(item);
    if (!published) return [];
    if (category && published.category !== category) return [];
    return [published];
  });
}

export function publishedCount(category: Category): number {
  return listPublicVariants(category).length;
}

export function matchesQuery(
  item: { name: string; aliases: string[]; category: string },
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (q === "pachadi" || q === "uragaya") {
    return item.category === "pickle" || item.aliases.includes(q);
  }
  if (q === "karam") {
    return item.name.toLowerCase().includes("karam") || item.aliases.includes("karam");
  }
  return (
    item.name.toLowerCase().includes(q) ||
    item.aliases.some((alias) => alias.toLowerCase().includes(q))
  );
}
