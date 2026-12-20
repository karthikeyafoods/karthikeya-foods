import Link from "next/link";
import { connection } from "next/server";
import { listPublicCatalogue } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";
import { categoryPath, shopHref, shopQuery } from "@/lib/site";
import { ProductCard } from "./ProductCard";
import { SearchIcon } from "./Icons";
import { Emblem } from "./Logo";

const SORTS = [
  { value: "featured", label: "Featured" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "name", label: "Name A to Z" },
];

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Shop listing. Search and sort are a plain GET form, so they work without
 * JavaScript and every result has a URL that can be shared or bookmarked.
 */
/** `category` is the category's URL slug, or null for the whole shop. */
export async function ShopView({ category, searchParams }: { category: string | null; searchParams: SearchParams }) {
  await connection();
  const { q, sort } = shopQuery(await searchParams);
  const result = await listPublicCatalogue(await getDb(), { category, q, sort });
  const path = category ? categoryPath(category) : "/shop";

  return (
    <>
      <form action={path} className="card mt-8 grid grid-cols-[1fr_auto] gap-3 p-3 sm:grid-cols-[1fr_13rem_auto] sm:items-end sm:gap-4 sm:p-4">
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="shop-q" className="label">
            Search
          </label>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-soft" />
            <input id="shop-q" name="q" type="search" defaultValue={q} placeholder="Try karam, pachadi or a podi name" className="field !pl-11" />
          </div>
        </div>
        <div>
          <label htmlFor="shop-sort" className="label">
            Sort by
          </label>
          <select id="shop-sort" name="sort" defaultValue={sort} className="field">
            {SORTS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn-primary self-end">
          <span className="sm:hidden">Go</span>
          <span className="hidden sm:inline">Show results</span>
        </button>
      </form>

      {result.categories.length > 1 && (
        <nav aria-label="Categories" className="mt-6">
          <ul className="scroll-row -mx-1 px-1 pb-1 sm:flex-wrap">
            {[{ key: "all", label: "All", count: null as number | null, href: shopHref("/shop", { q, sort }), current: !category }]
              .concat(
                result.categories.map((entry) => ({
                  key: entry.category,
                  label: entry.name,
                  count: entry.count as number | null,
                  href: shopHref(categoryPath(entry.slug), { q, sort }),
                  current: entry.slug === category,
                })),
              )
              .map((tab) => (
                <li key={tab.key}>
                  <Link
                    href={tab.href}
                    aria-current={tab.current ? "page" : undefined}
                    className="chip"
                  >
                    {tab.label}
                    {tab.count != null && <span className="chip-count">{tab.count}</span>}
                  </Link>
                </li>
              ))}
          </ul>
        </nav>
      )}

      <p className="mt-6 text-sm font-medium text-ink-soft" role="status">
        {result.products.length === 1 ? "1 product" : `${result.products.length} products`}
        {q && (
          <>
            {" "}
            for “{q}”.{" "}
            <Link href={shopHref(path, { sort })} className="font-semibold text-burgundy underline underline-offset-4">
              Clear search
            </Link>
          </>
        )}
      </p>

      {result.products.length > 0 ? (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
          {result.products.map((product) => (
            <ProductCard key={product.slug} product={product} />
          ))}
        </ul>
      ) : (
        <div className="mt-6 flex flex-col items-center rounded-3xl border border-dashed border-gold/60 bg-white/50 px-5 py-14 text-center">
          <Emblem size={72} className="opacity-90" />
          {q ? (
            <>
              <p className="mt-5 font-serif text-2xl text-burgundy">Nothing matches “{q}”</p>
              <p className="mt-2 max-w-md text-ink-soft">Try another word, such as karam or pachadi, or browse everything we make.</p>
              <Link href={shopHref(path, { sort })} className="btn btn-secondary mt-6">
                Clear search
              </Link>
            </>
          ) : (
            <>
              <p className="mt-5 font-serif text-2xl text-burgundy">Our first batch is being prepared</p>
              <p className="mt-2 max-w-md text-ink-soft">Nothing is on sale here yet. Read serving ideas while you wait.</p>
              <Link href="/serving-ideas" className="btn btn-secondary mt-6">
                Serving ideas
              </Link>
            </>
          )}
        </div>
      )}
    </>
  );
}
