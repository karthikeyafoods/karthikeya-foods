import Link from "next/link";
import type { PublicProduct } from "@/lib/catalogue-store";
import { CATEGORY_LABEL, formatWeight, productPath } from "@/lib/site";
import { Emblem } from "./Logo";
import { PriceTag } from "./PriceTag";

export function ProductCard({ product }: { product: PublicProduct }) {
  const pack = product.variants.find((variant) => variant.priced) ?? product.variants[0];
  const weight = formatWeight(pack?.weightGrams ?? null);
  return (
    <li className="group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-white/60 transition-colors hover:border-gold">
      <div className="flex aspect-[4/3] items-center justify-center bg-ivory-deep" aria-hidden="true">
        <Emblem size={84} className="opacity-90 transition-transform duration-200 group-hover:scale-105" />
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <p className="eyebrow">{CATEGORY_LABEL[product.category].plural.replace(/s$/, "")}</p>
        <h3 className="text-xl">
          <Link href={productPath(product.slug)} className="after:absolute after:inset-0 focus-visible:outline-none">
            {product.name}
          </Link>
        </h3>
        {weight && <p className="text-sm text-ink-soft">{weight} pack</p>}
        <div className="mt-auto pt-2">{pack && <PriceTag variant={pack} />}</div>
      </div>
    </li>
  );
}
