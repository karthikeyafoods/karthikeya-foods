import Link from "next/link";
import { Suspense } from "react";
import { CategoryNav, navLinkClass } from "./CategoryNav";
import { Emblem } from "./Logo";

export function SiteHeader() {
  return (
    <header className="border-b border-line bg-ivory">
      <div className="page flex items-center gap-3 py-3">
        <Link href="/" className="flex min-h-12 items-center gap-3" aria-label="Karthikeya Foods home">
          <Emblem size={52} />
          <span className="font-serif text-xl leading-none text-burgundy sm:text-2xl">Karthikeya Foods</span>
        </Link>
        <form action="/shop" role="search" className="ml-auto hidden w-64 md:block">
          <label htmlFor="site-search" className="sr-only">
            Search podis and pickles
          </label>
          <input id="site-search" name="q" type="search" placeholder="Search podis and pickles" className="field" />
        </form>
      </div>
      <nav aria-label="Main" className="page">
        <ul className="-mx-3 flex flex-wrap pb-1 text-[0.95rem]">
          <li>
            <Link href="/shop" className={navLinkClass}>
              Shop all
            </Link>
          </li>
          <Suspense fallback={null}>
            <CategoryNav />
          </Suspense>
          <li>
            <Link href="/serving-ideas" className={navLinkClass}>
              Serving ideas
            </Link>
          </li>
          <li>
            <Link href="/about" className={navLinkClass}>
              Our story
            </Link>
          </li>
          <li>
            <Link href="/help" className={navLinkClass}>
              Help
            </Link>
          </li>
          <li className="md:hidden">
            <Link href="/shop#shop-q" className={navLinkClass}>
              Search
            </Link>
          </li>
        </ul>
      </nav>
    </header>
  );
}
