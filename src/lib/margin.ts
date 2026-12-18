/**
 * Margin and markup, kept apart on purpose:
 *
 * - **Margin** is profit as a share of the selling price: (price − cost) ÷ price.
 * - **Markup** is profit as a share of the cost:          (price − cost) ÷ cost.
 *
 * A 25% retailer margin on a ₹100 MRP means the retailer buys at ₹75 and
 * keeps ₹25 — that is a 33.3% markup on their ₹75, not 25%.
 *
 * Prices are GST-inclusive paise (as on the pack). Profit is worked out on the
 * amount after GST, because GST is not income. Nothing here invents a figure:
 * when a cost is missing the result says so instead of guessing.
 */

export const BP = 10_000;

/** Price after GST, from a GST-inclusive price. */
export function exGst(inclusivePaise: number, gstBp: number): number {
  return Math.round((inclusivePaise * BP) / (BP + gstBp));
}

/** Retailer buying price for a given margin on MRP (basis points: 2500 = 25%). */
export function retailerPriceFromMrp(mrpPaise: number, marginBp: number): number {
  return Math.round((mrpPaise * (BP - marginBp)) / BP);
}

/** Profit ÷ price, in basis points. Null when the price is zero. */
export function marginBp(pricePaise: number, costPaise: number): number | null {
  return pricePaise > 0 ? Math.round(((pricePaise - costPaise) * BP) / pricePaise) : null;
}

/** Profit ÷ cost, in basis points. Null when the cost is zero or unknown. */
export function markupBp(pricePaise: number, costPaise: number): number | null {
  return costPaise > 0 ? Math.round(((pricePaise - costPaise) * BP) / costPaise) : null;
}

export type MarginInput = {
  mrpPaise: number;
  /** Our selling price to customers (online / counter). Defaults to MRP. */
  sellingPricePaise?: number | null;
  /** Cost to make one pack (ingredients, packing, labour). Null when not yet known. */
  unitCostPaise?: number | null;
  /** GST rate in basis points. Null when the owner has not confirmed it. */
  gstBp?: number | null;
  /** Retailer margin on MRP in basis points (default setting: 2500). */
  retailerMarginBp: number;
};

export type MarginResult = {
  retailerPricePaise: number;
  retailerMarginPaise: number;
  retailerMarginBp: number;
  /** The same retailer profit as a markup on the retailer's buying price. */
  retailerMarkupBp: number | null;
  /** Our results; null where a cost or GST rate is missing. */
  direct: { netPaise: number; profitPaise: number; marginBp: number | null; markupBp: number | null } | null;
  wholesale: { netPaise: number; profitPaise: number; marginBp: number | null; markupBp: number | null } | null;
  /** What is missing for a complete answer. */
  incomplete: string[];
};

export function calculateMargins(input: MarginInput): MarginResult {
  const retailerPricePaise = retailerPriceFromMrp(input.mrpPaise, input.retailerMarginBp);
  const retailerMarginPaise = input.mrpPaise - retailerPricePaise;
  const incomplete: string[] = [];
  if (input.unitCostPaise == null) incomplete.push("Unit cost");
  if (input.gstBp == null) incomplete.push("GST rate");
  const ours = (pricePaise: number) => {
    if (input.unitCostPaise == null || input.gstBp == null) return null;
    const netPaise = exGst(pricePaise, input.gstBp);
    return {
      netPaise,
      profitPaise: netPaise - input.unitCostPaise,
      marginBp: marginBp(netPaise, input.unitCostPaise),
      markupBp: markupBp(netPaise, input.unitCostPaise),
    };
  };
  return {
    retailerPricePaise,
    retailerMarginPaise,
    retailerMarginBp: input.retailerMarginBp,
    retailerMarkupBp: markupBp(input.mrpPaise, retailerPricePaise),
    direct: ours(input.sellingPricePaise ?? input.mrpPaise),
    wholesale: ours(retailerPricePaise),
    incomplete,
  };
}

/** "25.0%" from basis points. */
export function formatBp(bp: number | null): string {
  return bp == null ? "—" : `${(bp / 100).toFixed(1)}%`;
}
