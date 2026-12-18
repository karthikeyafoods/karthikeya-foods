import Link from "next/link";
import type { PublicProduct } from "@/lib/catalogue-store";
import Image from "next/image";
import { formatWeight, imageUrl, productPath, singular } from "@/lib/site";
import { ServingImage } from "./ServingImage";
import { PriceTag } from "./PriceTag";
import { VegMark } from "./VegMark";

export function ProductCard({ product }: { product: PublicProduct }) {
  const pack = product.variants.find((variant) => variant.priced) ?? product.variants[0];
  const weight = pack?.label ?? formatWeight(pack?.weightGrams ?? null);
  const photo = imageUrl(product.images[0]);
  return (
    <li className="group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-white transition-shadow hover:border-gold hover:shadow-lg focus-within:ring-2 focus-within:ring-green">
      <div className="relative flex aspect-[4/3] items-center justify-center bg-ivory-deep" aria-hidden="true">
        {photo ? (
          <Image src={photo} alt="" fill unoptimized className="object-cover" sizes="(min-width: 1024px) 25vw, 50vw" />
        ) : (
          <ServingImage slug={product.slug} />
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <p className="eyebrow flex items-center gap-2">
          {product.vegType && <VegMark type={product.vegType} />}
          {product.categoryName ? singular(product.categoryName) : null}
          {product.bestseller && <span className="rounded-full bg-gold/20 px-2 text-xs normal-case text-ink">Bestseller</span>}
        </p>
        <h3 className="text-xl">
          <Link href={productPath(product.slug)} className="after:absolute after:inset-0 focus-visible:outline-none">
            {product.name}
          </Link>
        </h3>
        {product.nameTe && (
          <p lang="te" className="-mt-1 text-sm text-ink-soft">
            {product.nameTe}
          </p>
        )}
        {weight && <p className="text-sm text-ink-soft">{weight} pack</p>}
        {!photo && <p className="text-xs text-ink-soft">Serving suggestion</p>}
        <div className="mt-auto pt-2">{pack && <PriceTag variant={pack} />}</div>
      </div>
    </li>
  );
}
