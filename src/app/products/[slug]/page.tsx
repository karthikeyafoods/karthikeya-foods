import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { DeliveryCheck } from "@/components/DeliveryCheck";
import { Emblem } from "@/components/Logo";
import { PriceTag } from "@/components/PriceTag";
import { getPublicProduct } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";
import { CATEGORY_LABEL, categoryPath, formatWeight, packLines, productPath } from "@/lib/site";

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
  const product = await getPublicProduct(await getDb(), slug);
  if (!product) notFound();
  const pinParam = (await searchParams).pin;
  const pin = (Array.isArray(pinParam) ? pinParam[0] : pinParam)?.trim().slice(0, 10) ?? "";
  const pack = product.variants.find((variant) => variant.priced) ?? product.variants[0];
  const weight = formatWeight(pack?.weightGrams ?? null);
  const lines = packLines(product.packText);
  const category = CATEGORY_LABEL[product.category];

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
          <li>
            <Link href={categoryPath(product.category)} className="inline-flex min-h-12 items-center hover:text-burgundy hover:underline">
              {category.plural}
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-ink">
            {product.name}
          </li>
        </ol>
      </nav>

      <div className="mt-4 grid gap-8 md:grid-cols-2 md:gap-12">
        <figure className="flex aspect-square flex-col items-center justify-center gap-4 rounded-3xl bg-ivory-deep">
          <Emblem size={180} />
          <figcaption className="text-sm text-ink-soft">Pack photo coming soon</figcaption>
        </figure>

        <div>
          <p className="eyebrow">{category.plural.replace(/s$/, "")}</p>
          <h1 className="mt-2 text-4xl sm:text-5xl">{product.name}</h1>
          {weight && <p className="mt-2 text-lg text-ink-soft">{weight} pack</p>}
          <div className="mt-5">{pack && <PriceTag variant={pack} size="lg" />}</div>
          <p className="mt-1 text-sm text-ink-soft">MRP inclusive of all taxes.</p>

          <div className="mt-6 space-y-3">
            <button type="button" className="btn btn-primary w-full sm:w-auto" disabled aria-describedby="ordering-note">
              Add to basket
            </button>
            <p id="ordering-note" className="text-sm text-ink-soft">
              Online ordering opens soon.
            </p>
          </div>

          <div className="mt-6">
            <DeliveryCheck action={productPath(product.slug)} pin={pin} />
          </div>

          {product.description && <p className="mt-8 text-lg">{product.description}</p>}

          <dl className="mt-8 divide-y divide-line border-y border-line">
            <Detail term="Ingredients">{product.ingredients}</Detail>
            <Detail term="Allergens">
              {product.allergens.length ? (
                <strong className="font-semibold">Contains {product.allergens.join(", ")}.</strong>
              ) : (
                "None declared."
              )}
            </Detail>
            <Detail term="Storage">{product.storage}</Detail>
            {weight && <Detail term="Net weight">{weight}</Detail>}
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
