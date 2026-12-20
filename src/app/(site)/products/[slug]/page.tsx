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
import { categoryPath, formatWeight, imageUrl, packLines, productPath, singular } from "@/lib/site";

export async function generateMetadata({ params }: PageProps<"/products/[slug]">): Promise<Metadata> {
  await connection();
  const product = await getPublicProduct(await getDb(), (await params).slug);
  if (!product) return { title: "Product not found" };
  return { title: product.name, description: product.description ?? `${product.name} from Karthikeya Foods.` };
}

/** Stable product URL. Pack QR codes point here, so the slug never changes. */
export default function ProductPage({ params, searchParams }: PageProps<"/products/[slug]">) {
  return (
    <Suspense fallback={<div className="page py-12 text-ink-soft">Loading product…</div>}>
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

  return (
    <div className="page py-8 sm:py-12">
      <nav aria-label="Breadcrumb" className="text-sm">
        <ol className="flex flex-wrap items-center gap-1 text-ink-soft">
          <li>
            <Link href="/shop" className="inline-flex min-h-12 items-center hover:text-burgundy hover:underline">
              Shop
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          {product.categorySlug && product.categoryName && (
            <>
              <li>
                <Link href={categoryPath(product.categorySlug)} className="inline-flex min-h-12 items-center hover:text-burgundy hover:underline">
                  {product.categoryName}
                </Link>
              </li>
              <li aria-hidden="true">/</li>
            </>
          )}
          <li aria-current="page" className="text-ink">
            {product.name}
          </li>
        </ol>
      </nav>

      <div className="mt-4 grid gap-8 md:grid-cols-2 md:gap-12">
        {photos.length ? (
          <div className="grid gap-3">
            {photos.slice(0, 4).map((src, index) => (
              <div key={src} className="relative aspect-square overflow-hidden rounded-3xl bg-ivory-deep">
                <Image src={src} alt={index === 0 ? `${product.name} pack` : ""} fill unoptimized className="object-cover" sizes="(min-width: 768px) 50vw, 100vw" />
              </div>
            ))}
          </div>
        ) : (
          <figure className="flex aspect-square flex-col items-center justify-center gap-4 rounded-3xl bg-ivory-deep">
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-3xl"><ServingImage slug={product.slug} /></div>
            <figcaption className="text-sm text-ink-soft">Serving suggestion · Packaging may differ</figcaption>
          </figure>
        )}

        <div>
          <p className="eyebrow flex items-center gap-2">
            {product.vegType && <VegMark type={product.vegType} size={18} />}
            {product.categoryName ? singular(product.categoryName) : null}
          </p>
          <h1 className="mt-2 text-4xl sm:text-5xl">{product.name}</h1>
          {product.nameTe && (
            <p lang="te" className="mt-1 text-2xl text-ink-soft">
              {product.nameTe}
            </p>
          )}
          {weight && <p className="mt-2 text-lg text-ink-soft">{weight} pack</p>}
          <div className="mt-5">{pack && <PriceTag variant={pack} size="lg" />}</div>
          <p className="mt-1 text-sm text-ink-soft">MRP inclusive of all taxes.</p>

          <div className="mt-6">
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

          <div className="mt-6">
            <DeliveryCheck action={productPath(product.slug)} pin={pin} />
          </div>

          {product.description && <p className="mt-8 text-lg">{product.description}</p>}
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
      <dt className="font-semibold">{term}</dt>
      <dd className="text-ink-soft">{children}</dd>
    </div>
  );
}
