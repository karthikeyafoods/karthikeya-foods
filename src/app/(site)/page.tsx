import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import Image from "next/image";
import { ProductCard } from "@/components/ProductCard";
import { Banners, StoryText } from "@/components/SiteContent";
import { ProductGridSkeleton } from "@/components/Skeletons";
import { ArrowIcon } from "@/components/Icons";
import { Emblem } from "@/components/Logo";
import { HalfPhoto } from "@/components/ServingImage";
import { listPublicCatalogue } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";
import { categoryPath } from "@/lib/site";

const IDEAS = [
  { title: "Podi with hot rice", text: "A spoon of podi and a little ghee, stirred into steaming rice.", image: "breakfast" },
  { title: "With idli and dosa", text: "Mix podi with oil or ghee for a dip, or spread it over dosa.", image: "dal" },
  { title: "On curd rice", text: "Sprinkle over curd rice for crunch, or eat a pickle alongside.", image: "leaf" },
];

const STORY_FALLBACK =
  "Our first collection brings together ten Andhra podis. Try Palli Karam with hot rice and ghee, or start your morning with Idli Karam and sesame oil.";

export default function HomePage() {
  return (
    <>
      <section className="kf-feast" aria-labelledby="welcome">
        <div className="page">
          <div className="kf-copy">
            <p className="kf-kicker">Karthikeya Foods &nbsp;/&nbsp; Andhra Pradesh</p>
            <h1 id="welcome">
              A spoonful <br />
              of <em>Andhra.</em>
            </h1>
            <p className="kf-telugu" lang="te">
              ప్రతి ముద్దలో మన ఇంటి రుచి
            </p>
            <p className="max-w-md text-base text-ivory/90 sm:text-lg">
              A pinch of podi on a hot dosa. A little avakaya with curd rice. Find the flavour that takes you home.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-5">
              <Link className="btn btn-gold group" href="/shop">
                Shop the range
                <ArrowIcon className="h-5 w-5 transition-transform group-hover:translate-x-1" />
              </Link>
              <Link className="py-3 font-semibold text-ivory underline decoration-gold decoration-2 underline-offset-[6px] hover:text-gold-soft" href="/serving-ideas">
                Serving ideas
              </Link>
            </div>
          </div>
        </div>
        <div className="kf-feast-art">
          <Image
            fill
            preload
           
            sizes="(max-width: 760px) 100vw, 60vw"
            src="/food/table.webp"
            alt="Andhra podis in brass bowls beside mango pickle, rice and dosa"
            className="object-cover"
          />
        </div>
      </section>

      <Suspense fallback={null}>
        <Banners />
      </Suspense>

      <section className="page py-12 sm:py-16" aria-labelledby="range-heading">
        <div className="max-w-2xl">
          <p className="eyebrow">Our range</p>
          <h2 id="range-heading" className="mt-2 text-3xl sm:text-[2.6rem]">
            From our kitchen
          </h2>
          <hr className="gold-rule mt-5" />
        </div>
        <Suspense fallback={<div className="mt-8"><ProductGridSkeleton label="Loading the range" /></div>}>
          <Range />
        </Suspense>
      </section>

      <section className="relative overflow-hidden bg-green text-ivory" aria-labelledby="ideas-heading">
        <div aria-hidden="true" className="absolute inset-0 opacity-[0.06] [background-image:radial-gradient(circle_at_1px_1px,#fbf6ea_1px,transparent_0)] [background-size:22px_22px]" />
        <div className="page relative py-14 sm:py-20">
          <p className="eyebrow !text-gold-soft">Serving ideas</p>
          <h2 id="ideas-heading" className="mt-2 max-w-2xl text-3xl text-ivory sm:text-[2.6rem]">
            Three ways to enjoy your first spoonful
          </h2>
          <ul className="mt-10 grid gap-5 sm:grid-cols-3">
            {IDEAS.map((idea, index) => (
              <li key={idea.title} className="group overflow-hidden rounded-2xl border border-ivory/20 bg-ivory/[0.06] transition-colors hover:bg-ivory/10">
                <div className="relative aspect-[16/10] overflow-hidden" aria-hidden="true">
                  <HalfPhoto name={idea.image} sizes="(min-width: 640px) 33vw, 100vw" className="transition-transform duration-700 group-hover:scale-105" />
                  <span className="absolute left-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-ivory font-serif text-lg text-green">{index + 1}</span>
                </div>
                <div className="p-5">
                  <h3 className="text-xl text-ivory">{idea.title}</h3>
                  <p className="mt-2 text-ivory/85">{idea.text}</p>
                </div>
              </li>
            ))}
          </ul>
          <Link href="/serving-ideas" className="btn mt-10 border-[1.5px] border-ivory text-ivory hover:bg-ivory hover:text-green">
            More serving ideas
          </Link>
        </div>
      </section>

      <section className="page grid gap-8 py-14 sm:py-20 md:grid-cols-2 md:items-center md:gap-14" aria-labelledby="story-heading">
        <div className="relative aspect-[5/4] overflow-hidden rounded-3xl shadow-[var(--shadow-lift)]" aria-hidden="true">
          <HalfPhoto name="gram" sizes="(min-width: 768px) 50vw, 100vw" />
          <div className="absolute inset-0 rounded-3xl ring-1 ring-inset ring-gold/40" />
        </div>
        <div>
          <p className="eyebrow">Our story</p>
          <h2 id="story-heading" className="mt-2 text-3xl sm:text-[2.6rem]">
            Made in small batches
          </h2>
          <hr className="gold-rule my-5" />
          <div className="text-lg leading-relaxed text-ink-soft">
            <Suspense fallback={<p>{STORY_FALLBACK}</p>}>
              <StoryText fallback={STORY_FALLBACK} />
            </Suspense>
          </div>
          <Link href="/about" className="btn btn-secondary mt-7">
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
      <div className="card mt-8 flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:p-8">
        <Emblem size={64} className="shrink-0" />
        <div className="flex-1">
          <p className="font-serif text-2xl text-burgundy">Our first batch is being prepared</p>
          <p className="mt-1 text-ink-soft">The podis will appear here as soon as they are ready to order.</p>
        </div>
        <Link href="/serving-ideas" className="btn btn-secondary">
          Serving ideas
        </Link>
      </div>
    );
  }
  return (
    <div className="mt-8 space-y-14">
      {categories.length > 1 && (
        <nav aria-label="Browse by category">
          <ul className="scroll-row -mx-1 px-1 pb-1">
            {categories.map(({ category, slug, name, count }) => (
              <li key={category}>
                <Link href={categoryPath(slug)} className="chip">
                  {name} <span className="chip-count">{count}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {categories.map(({ category, codes, slug, name, nameTe, description, count }) => (
        <div key={category}>
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
            <div>
              <h3 className="text-2xl sm:text-3xl">
                {name}
                {nameTe && (
                  <span lang="te" className="ml-3 font-telugu text-lg text-ink-soft">
                    {nameTe}
                  </span>
                )}
              </h3>
              {description && <p className="mt-1 text-ink-soft">{description}</p>}
            </div>
            <Link href={categoryPath(slug)} className="group inline-flex min-h-12 items-center gap-2 font-semibold text-burgundy">
              <span className="underline decoration-gold decoration-2 underline-offset-[6px]">
                See all {count} {name.toLowerCase()}
              </span>
              <ArrowIcon className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Link>
          </div>
          <ul className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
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
