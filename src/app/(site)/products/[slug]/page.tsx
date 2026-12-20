import { FSSAI_LICENCE_NUMBER, shelfLifeText } from "@/lib/business";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AddToBasket } from "@/components/AddToBasket";
import { DeliveryCheck } from "@/components/DeliveryCheck";
import { FavouriteButton } from "@/components/FavouriteButton";
import { ServingImage } from "@/components/ServingImage";
import { PriceTag } from "@/components/PriceTag";
import { getPublicProduct, listPublicCatalogue } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";
import { packAvailability } from "@/lib/store/quote";
import Image from "next/image";
import { VegMark } from "@/components/VegMark";
import { ProductPageSkeleton } from "@/components/Skeletons";
import { TruckIcon } from "@/components/Icons";
import { categoryPath, formatWeight, imageUrl, packLines, productPath, singular } from "@/lib/site";

export async function generateMetadata({ params }: PageProps<"/products/[slug]">): Promise<Metadata> {
  await connection();
  const product = await getPublicProduct(await getDb(), (await params).slug);
  if (!product) return { title: "Product not found" };
  const description = product.description ?? `${product.name} from Karthikeya Foods.`;
  // Only a real product photograph is offered to link previews; otherwise the site's own share card is used.
  const photo = imageUrl(product.images[0]);
  return {
    title: product.name,
    description,
    alternates: { canonical: productPath(product.slug) },
    openGraph: { title: `${product.name} | Karthikeya Foods`, description, url: productPath(product.slug), ...(photo ? { images: [{ url: photo, alt: `${product.name} pack` }] } : {}) },
  };
}

/** Stable product URL. Pack QR codes point here, so the slug never changes. */
export default function ProductPage({ params, searchParams }: PageProps<"/products/[slug]">) {
  return (
    <Suspense fallback={<ProductPageSkeleton />}>
      <Product params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Product({ params, searchParams }: Pick<PageProps<"/products/[slug]">, "params" | "searchParams">) {
  await connection();
  const { slug } = await params;
  const db = await getDb();
  const product = await getPublicProduct(db, slug);
  if (!product) notFound();
  const stock = await packAvailability(db, product.variants.map((variant) => variant.sku));
  const packs = product.variants.map((variant) => ({
    sku: variant.sku,
    label: variant.label ?? formatWeight(variant.weightGrams) ?? variant.sku,
    pricePaise: variant.sellingPricePaise,
    ...(stock.get(variant.sku) ?? { sellable: false, available: 0 }),
  }));
  const soldOut = packs.some((item) => item.sellable) && packs.every((item) => !item.sellable || item.available === 0);
  let alternatives: Array<{ slug: string; name: string }> = [];
  if (soldOut) {
    const others = (await listPublicCatalogue(db, { category: product.category })).products.filter((item) => item.slug !== product.slug);
    const otherStock = await packAvailability(db, others.flatMap((item) => item.variants.map((variant) => variant.sku)));
    alternatives = others
      .filter((item) => item.variants.some((variant) => (otherStock.get(variant.sku)?.available ?? 0) > 0))
      .slice(0, 3)
      .map((item) => ({ slug: item.slug, name: item.name }));
  }
  const pinParam = (await searchParams).pin;
  const pin = (Array.isArray(pinParam) ? pinParam[0] : pinParam)?.trim().slice(0, 10) ?? "";
  const pack = product.variants.find((variant) => variant.priced) ?? product.variants[0];
  const weight = formatWeight(pack?.weightGrams ?? null);
  const lines = packLines(product.packText);
  const photos = product.images.flatMap((key) => imageUrl(key) ?? []);
  // Search engines: facts from the catalogue and live stock only (no ratings or reviews).
  const priced = packs.filter((item) => item.pricePaise != null);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    ...(product.description ? { description: product.description } : {}),
    ...(photos.length ? { image: photos } : {}),
    brand: { "@type": "Brand", name: "Karthikeya Foods" },
    ...(priced.length
      ? {
          offers: priced.map((item) => ({
            "@type": "Offer",
            sku: item.sku,
            priceCurrency: "INR",
            price: ((item.pricePaise ?? 0) / 100).toFixed(2),
            availability: item.sellable && item.available > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
          })),
        }
      : {}),
  };

  return (
    <div className="page py-8 sm:py-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <nav aria-label="Breadcrumb" className="text-sm">
        <ol className="flex flex-wrap items-center gap-2 text-ink-soft">
          <li>
            <Link href="/shop" className="inline-flex min-h-12 items-center hover:text-burgundy hover:underline">
              Shop
            </Link>
          </li>
          <li aria-hidden="true" className="text-gold">/</li>
          {product.categorySlug && product.categoryName && (
            <>
              <li>
                <Link href={categoryPath(product.categorySlug)} className="inline-flex min-h-12 items-center hover:text-burgundy hover:underline">
                  {product.categoryName}
                </Link>
              </li>
              <li aria-hidden="true" className="text-gold">/</li>
            </>
          )}
          <li aria-current="page" className="text-ink">
            {product.name}
          </li>
        </ol>
      </nav>

      <div className="mt-4 grid gap-8 md:grid-cols-2 md:items-start md:gap-12">
        {photos.length ? (
          <div className="grid gap-3 md:sticky md:top-36">
            {photos.slice(0, 4).map((src, index) => (
              <div key={src} className="relative aspect-square overflow-hidden rounded-3xl bg-ivory-deep">
                <Image src={src} alt={index === 0 ? `${product.name} pack` : ""} fill unoptimized className="object-cover" sizes="(min-width: 768px) 50vw, 100vw" />
              </div>
            ))}
          </div>
        ) : (
          <figure className="fade-up md:sticky md:top-36">
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-3xl shadow-[var(--shadow-lift)] ring-1 ring-inset ring-gold/30">
              <ServingImage slug={product.slug} sizes="(min-width: 768px) 50vw, 100vw" priority />
            </div>
            <figcaption className="mt-3 text-center text-sm text-ink-soft">Serving suggestion · Packaging may differ</figcaption>
          </figure>
        )}

        <div>
          <p className="eyebrow flex items-center gap-2">
            {product.vegType && <VegMark type={product.vegType} size={18} />}
            {product.categoryName ? singular(product.categoryName) : null}
          </p>
          <h1 className="mt-2 text-4xl sm:text-[3.25rem]">{product.name}</h1>
          {product.nameTe && (
            <p lang="te" className="mt-1 text-2xl text-ink-soft">
              {product.nameTe}
            </p>
          )}
          {weight && <p className="mt-2 text-lg text-ink-soft">{weight} pack</p>}
          <div className="mt-6 rounded-2xl border border-line bg-white/70 p-4 shadow-[var(--shadow-card)] sm:p-5">
          <div>{pack && <PriceTag variant={pack} size="lg" />}</div>
          <p className="mt-1 text-sm text-ink-soft">MRP inclusive of all taxes.</p>

          <div className="mt-5 border-t border-line pt-5">
            <AddToBasket name={product.name} slug={product.slug} packs={packs} />
            {alternatives.length > 0 && (
              <div className="mt-4 rounded-2xl bg-ivory-deep p-4">
                <h2 className="font-sans text-base font-semibold">In stock now</h2>
                <ul className="mt-2 space-y-1">
                  {alternatives.map((item) => (
                    <li key={item.slug}>
                      <Link href={productPath(item.slug)} className="inline-flex min-h-12 items-center text-burgundy underline underline-offset-4">
                        {item.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <FavouriteButton slug={product.slug} />
          </div>
          </div>

          <div className="mt-5">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-green">
              <TruckIcon className="h-5 w-5" /> Delivery to your door
            </p>
            <DeliveryCheck action={productPath(product.slug)} pin={pin} />
          </div>

          {product.description && <p className="mt-8 text-lg leading-relaxed">{product.description}</p>}
          {product.descriptionTe && (
            <p lang="te" className="mt-3 text-lg">
              {product.descriptionTe}
            </p>
          )}

          <dl className="mt-8 divide-y divide-line border-y border-line">
            {product.vegType && (
              <Detail term="Food type">
                <span className="inline-flex items-center gap-2">
                  <VegMark type={product.vegType} /> {product.vegType === "veg" ? "Vegetarian" : "Non-vegetarian"}
                </span>
              </Detail>
            )}
            <Detail term="Ingredients">
              {product.ingredients}
              {product.ingredientsTe && (
                <span lang="te" className="mt-1 block">
                  {product.ingredientsTe}
                </span>
              )}
            </Detail>
            <Detail term="Allergens">
              {product.allergens.length ? (
                <strong className="font-semibold">Contains {product.allergens.join(", ")}.</strong>
              ) : (
                "None declared."
              )}
            </Detail>
            <Detail term="Storage">{product.storage}</Detail>
            {product.shelfLifeDays ? <Detail term="Best before">{shelfLifeText(product.shelfLifeDays)} from packing</Detail> : null}
            <Detail term="FSSAI licence">{FSSAI_LICENCE_NUMBER}</Detail>
            {(product.usage || product.usageTe) && (
              <Detail term="How to use">
                {product.usage}
                {product.usageTe && (
                  <span lang="te" className="mt-1 block">
                    {product.usageTe}
                  </span>
                )}
              </Detail>
            )}
            {weight && <Detail term="Net weight">{weight}</Detail>}
            {product.manufacturing && <Detail term="Made by">{product.manufacturing}</Detail>}
          </dl>

          {lines.length > 0 && (
            <section className="mt-8" aria-labelledby="pack-text">
              <h2 id="pack-text" className="text-2xl">
                On the pack
              </h2>
              <div className="mt-3 space-y-2 rounded-2xl bg-ivory-deep p-4">
                {lines.map((line, index) => (
                  <p key={index} lang={line.lang ?? undefined} className="whitespace-pre-line">
                    {line.text}
                  </p>
                ))}
              </div>
            </section>
          )}

          {product.nutrition && product.nutrition.length > 0 && (
            <section className="mt-8" aria-labelledby="nutrition">
              <h2 id="nutrition" className="text-2xl">
                Nutrition
              </h2>
              <table className="mt-3 w-full text-left text-sm">
                <tbody className="divide-y divide-line">
                  {product.nutrition.map((row) => (
                    <tr key={row.label}>
                      <th scope="row" className="py-2 font-semibold">
                        {row.label}
                      </th>
                      <td className="py-2 text-ink-soft">{row.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function Detail({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-4 sm:grid-cols-[9rem_1fr]">
      <dt className="text-sm font-semibold uppercase tracking-wide text-ink">{term}</dt>
      <dd className="text-ink-soft">{children}</dd>
    </div>
  );
}
