import Link from "next/link";
import type { PublicProduct } from "@/lib/catalogue-store";
import Image from "next/image";
import { formatWeight, imageUrl, productPath, singular } from "@/lib/site";
import { ServingImage } from "./ServingImage";
import { PriceTag } from "./PriceTag";
import { VegMark } from "./VegMark";
import { ArrowIcon } from "./Icons";

export function ProductCard({ product }: { product: PublicProduct }) {
  const pack = product.variants.find((variant) => variant.priced) ?? product.variants[0];
  const weight = pack?.label ?? formatWeight(pack?.weightGrams ?? null);
  const photo = imageUrl(product.images[0]);
  return (
    <li className="kf-card group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-[var(--shadow-card)] focus-within:ring-2 focus-within:ring-green focus-within:ring-offset-2 focus-within:ring-offset-ivory">
      <div className="relative aspect-[4/3] overflow-hidden bg-ivory-deep" aria-hidden="true">
        {photo ? (
          <Image src={photo} alt="" fill unoptimized className="kf-photo object-cover" sizes="(min-width: 1024px) 25vw, 50vw" />
        ) : (
          <>
            <ServingImage slug={product.slug} />
            <span className="absolute bottom-2 left-2 rounded-full bg-ink/55 px-2 py-0.5 text-[0.68rem] font-medium text-ivory backdrop-blur-sm">Serving suggestion</span>
          </>
        )}
        {product.bestseller && (
          <span className="absolute left-2 top-2 rounded-full bg-gold px-2.5 py-0.5 text-xs font-semibold text-ink shadow-sm">Bestseller</span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3 sm:p-4">
        <p className="eyebrow flex items-center gap-2 !text-[0.7rem]">
          {product.vegType && <VegMark type={product.vegType} size={14} />}
          {product.categoryName ? singular(product.categoryName) : null}
        </p>
        <h3 className="text-lg leading-snug sm:text-xl">
          <Link href={productPath(product.slug)} className="after:absolute after:inset-0 focus-visible:outline-none">
            {product.name}
          </Link>
        </h3>
        {product.nameTe && (
          <p lang="te" className="-mt-0.5 text-sm text-ink-soft">
            {product.nameTe}
          </p>
        )}
        {weight && <p className="text-sm text-ink-soft">{weight} pack</p>}
        <div className="mt-auto flex items-end justify-between gap-2 border-t border-line/70 pt-3">
          {pack && <PriceTag variant={pack} />}
          <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-burgundy-tint text-burgundy transition-colors group-hover:bg-burgundy group-hover:text-ivory">
            <ArrowIcon className="h-4 w-4" />
          </span>
        </div>
      </div>
    </li>
  );
}
