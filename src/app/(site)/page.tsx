import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import Image from "next/image";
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
      <section className="kf-feast" aria-labelledby="welcome">
        <div className="page">
          <div className="kf-copy">
            <p className="kf-kicker">Karthikeya Foods &nbsp; / &nbsp; Andhra Pradesh</p>
            <h1 id="welcome">A spoonful <br />of <em>Andhra.</em></h1>
            <p className="kf-telugu" lang="te">ప్రతి ముద్దలో మన ఇంటి రుచి</p>
            <p className="max-w-md text-base text-ivory/90 sm:text-lg">A pinch of podi on a hot dosa. A little avakaya with curd rice. Find the flavour that takes you home.</p>
            <div className="mt-7 flex flex-wrap items-center gap-5">
              <Link className="btn bg-ivory text-burgundy hover:bg-gold-soft" href="/shop">Shop the range <span aria-hidden="true">→</span></Link>
              <Link className="py-3 font-semibold text-ivory underline underline-offset-4" href="/serving-ideas">Serving ideas</Link>
            </div>
          </div>
        </div>
        <div className="kf-feast-art">
          <Image fill unoptimized preload src="/food/table.webp" alt="Andhra podis in brass bowls beside mango pickle, rice and dosa" className="object-cover" />
        </div>
      </section>

      <Suspense fallback={null}>
        <Banners />
      </Suspense>

      <section className="page py-10 sm:py-14" aria-labelledby="range-heading">
        <h2 id="range-heading" className="text-3xl sm:text-4xl">
          From our kitchen
        </h2>
        <hr className="gold-rule my-5" />
        <Suspense fallback={<p className="text-ink-soft">Loading the range…</p>}>
          <Range />
        </Suspense>
      </section>

      <section className="bg-green text-ivory" aria-labelledby="ideas-heading">
        <div className="page py-14">
          <h2 id="ideas-heading" className="text-3xl text-ivory sm:text-4xl">
            Three ways to enjoy your first spoonful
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
          <Suspense fallback={<p className="text-lg text-ink-soft">Our first collection brings together ten Andhra podis. Try Palli Karam with hot rice and ghee, or start your morning with Idli Karam and sesame oil.</p>}>
            <StoryText fallback="Our first collection brings together ten Andhra podis. Try Palli Karam with hot rice and ghee, or start your morning with Idli Karam and sesame oil." />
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
