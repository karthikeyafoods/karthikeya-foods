import type { Category } from "./catalogue";
import { formatInr } from "./money";

/** Shop URLs use plural words; the catalogue uses singular categories. */
export const CATEGORY_ROUTES = {
  podis: "podi",
  pickles: "pickle",
} as const satisfies Record<string, Category>;

export type CategoryRoute = keyof typeof CATEGORY_ROUTES;

export const CATEGORY_LABEL: Record<Category, { plural: string; blurb: string }> = {
  podi: {
    plural: "Podis",
    blurb: "Andhra spice powders for hot rice, ghee, idli and dosa.",
  },
  pickle: {
    plural: "Pickles",
    blurb: "Andhra pachadi and uragaya, made in small batches.",
  },
};

export function categoryFromRoute(route: string): Category | null {
  return Object.hasOwn(CATEGORY_ROUTES, route) ? CATEGORY_ROUTES[route as CategoryRoute] : null;
}

export function categoryPath(category: Category): string {
  return category === "podi" ? "/shop/podis" : "/shop/pickles";
}

export function productPath(slug: string): string {
  return `/products/${slug}`;
}

export function formatWeight(grams: number | null): string | null {
  if (grams == null) return null;
  return grams >= 1000 && grams % 1000 === 0 ? `${grams / 1000} kg` : `${grams} g`;
}

/**
 * How a customer price reads. The selling price is what they pay; the MRP
 * (inclusive of all taxes, as printed on the pack) is shown beside it when higher.
 */
export function priceDisplay(variant: { mrpPaise: number | null; sellingPricePaise: number | null }) {
  if (variant.sellingPricePaise == null) return { price: null, mrp: null, saving: null };
  const mrp = variant.mrpPaise != null && variant.mrpPaise > variant.sellingPricePaise ? variant.mrpPaise : null;
  return {
    price: formatInr(variant.sellingPricePaise),
    mrp: mrp == null ? null : formatInr(mrp),
    saving: mrp == null ? null : formatInr(mrp - variant.sellingPricePaise),
  };
}

/**
 * Approved bilingual pack text is kept verbatim. Accepted shapes:
 * a string, a list of strings, or a list of { lang, text }.
 */
export type PackLine = { lang: string | null; text: string };

export function packLines(packText: unknown): PackLine[] {
  if (typeof packText === "string") return packText.trim() ? [{ lang: null, text: packText }] : [];
  if (!Array.isArray(packText)) return [];
  return packText.flatMap((entry): PackLine[] => {
    if (typeof entry === "string") return entry.trim() ? [{ lang: null, text: entry }] : [];
    if (entry && typeof entry === "object" && typeof (entry as { text?: unknown }).text === "string") {
      const { lang, text } = entry as { lang?: unknown; text: string };
      return text.trim() ? [{ lang: typeof lang === "string" && /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(lang) ? lang : null, text }] : [];
    }
    return [];
  });
}

/** Keep only known shop query values, so shared URLs stay clean and safe. */
export function shopQuery(input: { q?: string | string[]; sort?: string | string[] }) {
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
  const q = first(input.q).trim().slice(0, 60);
  const sortRaw = first(input.sort);
  const sort = ["featured", "price-asc", "price-desc", "name"].includes(sortRaw) ? sortRaw : "featured";
  return { q, sort };
}

export function shopHref(path: string, query: { q?: string; sort?: string }): string {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.sort && query.sort !== "featured") params.set("sort", query.sort);
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}
