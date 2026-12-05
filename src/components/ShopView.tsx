import Link from "next/link";
import { connection } from "next/server";
import type { Category } from "@/lib/catalogue";
import { listPublicCatalogue } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";
import { CATEGORY_LABEL, categoryPath, shopHref, shopQuery } from "@/lib/site";
import { ProductCard } from "./ProductCard";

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
export async function ShopView({ category, searchParams }: { category: Category | null; searchParams: SearchParams }) {
  await connection();
  const { q, sort } = shopQuery(await searchParams);
  const result = await listPublicCatalogue(await getDb(), { category, q, sort });
  const path = category ? categoryPath(category) : "/shop";

  return (
    <>
      <form action={path} className="mt-8 grid gap-4 rounded-2xl border border-line bg-white/50 p-4 sm:grid-cols-[1fr_14rem_auto] sm:items-end">
        <div>
          <label htmlFor="shop-q" className="label">
            Search
          </label>
          <input id="shop-q" name="q" type="search" defaultValue={q} placeholder="Try karam, pachadi or a podi name" className="field" />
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
        <button type="submit" className="btn btn-primary">
          Show results
        </button>
      </form>

      {result.categories.length > 1 && (
        <nav aria-label="Categories" className="mt-6">
          <ul className="flex flex-wrap gap-2">
            {[{ key: "all", label: "All", href: shopHref("/shop", { q, sort }), current: !category }]
              .concat(
                result.categories.map((entry) => ({
                  key: entry.category,
                  label: CATEGORY_LABEL[entry.category].plural,
                  href: shopHref(categoryPath(entry.category), { q, sort }),
                  current: entry.category === category,
                })),
              )
              .map((tab) => (
                <li key={tab.key}>
                  <Link
                    href={tab.href}
                    aria-current={tab.current ? "page" : undefined}
                    className={`btn ${tab.current ? "btn-primary" : "btn-secondary"}`}
                  >
                    {tab.label}
                  </Link>
                </li>
              ))}
          </ul>
        </nav>
      )}

      <p className="mt-6 text-ink-soft" role="status">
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
        <ul className="mt-6 grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {result.products.map((product) => (
            <ProductCard key={product.slug} product={product} />
          ))}
        </ul>
      ) : (
        <div className="mt-6 rounded-2xl border border-dashed border-line px-5 py-10 text-center">
          {q ? (
            <p className="text-lg">Nothing matches “{q}”. Try another word, such as karam or pachadi.</p>
          ) : (
            <p className="text-lg">
              Nothing is on sale here yet. Our first batch is being prepared.{" "}
              <Link href="/serving-ideas" className="text-burgundy underline underline-offset-4">
                Read serving ideas
              </Link>{" "}
              while you wait.
            </p>
          )}
        </div>
      )}
    </>
  );
}
