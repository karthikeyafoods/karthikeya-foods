import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { FullLogo } from "@/components/Logo";
import { ProductCard } from "@/components/ProductCard";
import { Banners, StoryText } from "@/components/SiteContent";
import { listPublicCatalogue } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";
import { categoryPath } from "@/lib/site";

const IDEAS = [
  { title: "Podi with hot rice", text: "A spoon of podi and a little ghee, stirred into steaming rice." },
  { title: "With idli and dosa", text: "Mix podi with oil or ghee for a dip, or spread it over dosa." },
  { title: "On curd rice", text: "Sprinkle over curd rice for crunch, or eat a pickle alongside." },
];

export default function HomePage() {
  return (
    <>
      <section className="border-b border-line">
        <div className="page grid items-center gap-10 py-12 md:grid-cols-[1.15fr_1fr] md:py-20">
          <div>
            <p className="eyebrow">Andhra podis and pickles</p>
            <h1 className="mt-3 text-[2.6rem] sm:text-6xl">Put the rice on. We&apos;ll bring the flavour.</h1>
            <p className="mt-5 max-w-xl text-lg text-ink-soft">
              Andhra podis and pickles, made in small batches and packed for everyday meals.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/shop" className="btn btn-primary">
                Explore the Range
              </Link>
              <Link href="/serving-ideas" className="btn btn-secondary">
                Serving ideas
              </Link>
            </div>
          </div>
          <div className="flex justify-center md:justify-end">
            <div className="rounded-[2rem] bg-ivory-deep p-6 sm:p-10">
              <FullLogo width={340} className="h-auto w-full max-w-[340px]" />
            </div>
          </div>
        </div>
      </section>

      <Suspense fallback={null}>
        <Banners />
      </Suspense>

      <section className="page py-14" aria-labelledby="range-heading">
        <h2 id="range-heading" className="text-3xl sm:text-4xl">
          The range
        </h2>
        <hr className="gold-rule my-5" />
        <Suspense fallback={<p className="text-ink-soft">Loading the range…</p>}>
          <Range />
        </Suspense>
      </section>

      <section className="bg-green text-ivory" aria-labelledby="ideas-heading">
        <div className="page py-14">
          <h2 id="ideas-heading" className="text-3xl text-ivory sm:text-4xl">
            How to eat it
          </h2>
          <ul className="mt-8 grid gap-5 sm:grid-cols-3">
            {IDEAS.map((idea) => (
              <li key={idea.title} className="rounded-2xl border border-ivory/25 p-5">
                <h3 className="text-xl text-ivory">{idea.title}</h3>
                <p className="mt-2 text-ivory/85">{idea.text}</p>
              </li>
            ))}
          </ul>
          <Link
            href="/serving-ideas"
            className="btn mt-8 border-[1.5px] border-ivory text-ivory hover:bg-ivory hover:text-green"
          >
            More serving ideas
          </Link>
        </div>
      </section>

      <section className="page grid gap-6 py-14 md:grid-cols-[1fr_1.4fr] md:items-center" aria-labelledby="story-heading">
        <h2 id="story-heading" className="text-3xl sm:text-4xl">
          Made in small batches
        </h2>
        <div>
          <Suspense fallback={<p className="text-lg text-ink-soft">Twelve podis to begin with, each made in a small first batch, with pickles to follow.</p>}>
            <StoryText fallback="Twelve podis to begin with, each made in a small first batch, with pickles to follow." />
          </Suspense>
          <Link href="/about" className="btn btn-secondary mt-6">
            Read our story
          </Link>
        </div>
      </section>
    </>
  );
}

/** Published categories with a few packs each. Empty categories are left out. */
async function Range() {
  await connection();
  const { categories, products } = await listPublicCatalogue(await getDb());
  if (categories.length === 0) {
    return (
      <p className="max-w-xl text-lg text-ink-soft">
        Our first batch is being prepared. The podis will appear here as soon as they are ready to order.
      </p>
    );
  }
  return (
    <div className="space-y-12">
      {categories.map(({ category, codes, slug, name, nameTe, description, count }) => (
        <div key={category}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="text-2xl">
                {name}
                {nameTe && (
                  <span lang="te" className="ml-2 text-lg text-ink-soft">
                    {nameTe}
                  </span>
                )}
              </h3>
              {description && <p className="mt-1 text-ink-soft">{description}</p>}
            </div>
            <Link href={categoryPath(slug)} className="flex min-h-12 items-center font-semibold text-burgundy underline underline-offset-4">
              See all {count} {name.toLowerCase()}
            </Link>
          </div>
          <ul className="mt-6 grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 lg:grid-cols-4">
            {products
              .filter((product) => codes.includes(product.category))
              .slice(0, 4)
              .map((product) => (
                <ProductCard key={product.slug} product={product} />
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
