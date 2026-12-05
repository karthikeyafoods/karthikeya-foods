import { priceDisplay } from "@/lib/site";

/** Selling price with the pack MRP (inclusive of all taxes) beside it when higher. */
export function PriceTag({
  variant,
  size = "md",
}: {
  variant: { mrpPaise: number | null; sellingPricePaise: number | null };
  size?: "md" | "lg";
}) {
  const { price, mrp } = priceDisplay(variant);
  if (!price) return <p className="text-ink-soft">Price to be announced</p>;
  return (
    <p className="flex flex-wrap items-baseline gap-x-2">
      <span className={size === "lg" ? "font-serif text-3xl text-ink" : "text-lg font-semibold text-ink"}>{price}</span>
      {mrp && (
        <span className="text-sm text-ink-soft">
          MRP <s>{mrp}</s>
        </span>
      )}
    </p>
  );
}
