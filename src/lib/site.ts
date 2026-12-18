import { formatInr } from "./money";

/** Category pages live at /shop/<slug>. Categories and their slugs are managed in the staff app. */
export function categoryPath(slug: string): string {
  return `/shop/${slug}`;
}

/** Singular label for a product card, e.g. "Podis" → "Podi". */
export function singular(name: string): string {
  return name.replace(/s$/, "");
}

/**
 * Address for a stored image. Full https URLs and site paths are used as
 * they are; storage keys need NEXT_PUBLIC_MEDIA_BASE_URL (the S3/CloudFront
 * address), otherwise no image is shown.
 */
export function imageUrl(key: string | null | undefined): string | null {
  if (!key) return null;
  if (key.startsWith("https://") || key.startsWith("/")) return key;
  const base = process.env.NEXT_PUBLIC_MEDIA_BASE_URL?.replace(/\/$/, "");
  return base ? `${base}/${key.replace(/^\//, "")}` : null;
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
