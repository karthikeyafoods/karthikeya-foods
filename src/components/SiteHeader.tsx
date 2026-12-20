import { MobileMenu } from "./MobileMenu";
import Link from "next/link";
import { Suspense } from "react";
import { BasketLink } from "./BasketLink";
import { CategoryNav, navLinkClass } from "./CategoryNav";
import { Emblem } from "./Logo";
import { AccountIcon, SearchIcon } from "./Icons";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-ivory/95 backdrop-blur-md supports-[backdrop-filter]:bg-ivory/85">
      <div className="page flex items-center gap-3 py-2.5 md:py-3">
        <Link href="/" className="group flex min-h-12 min-w-0 items-center gap-2.5 sm:gap-3" aria-label="Karthikeya Foods home">
          <Emblem size={44} className="shrink-0 transition-transform duration-300 group-hover:-rotate-3" />
          <span className="flex flex-col leading-none">
            <span className="whitespace-nowrap font-serif text-[1.15rem] text-burgundy min-[400px]:text-xl sm:text-2xl">Karthikeya Foods</span>
            <span className="mt-1 hidden text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-gold-ink sm:block">A spoonful of Andhra</span>
          </span>
        </Link>
        <form action="/shop" role="search" className="relative ml-auto hidden w-72 lg:block">
          <label htmlFor="site-search" className="sr-only">
            Search podis and pickles
          </label>
          <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-soft" />
          <input id="site-search" name="q" type="search" placeholder="Search podis and pickles" className="field !rounded-full !pl-11" />
        </form>
        <div className="ml-auto flex items-center gap-1 lg:ml-0">
          <Link href="/account" className="hidden min-h-12 items-center gap-2 rounded-full px-3 font-semibold text-burgundy hover:bg-burgundy-tint md:inline-flex">
            <AccountIcon className="h-5 w-5" />
            Account
          </Link>
          <BasketLink />
          <MobileMenu />
        </div>
      </div>
      {/* Phones: categories one swipe away instead of hidden in a menu. */}
      <nav aria-label="Shop" className="border-t border-line/70 md:hidden">
        <ul className="page scroll-row py-2 text-sm">
          <li>
            <Link href="/shop" className="chip">
              Shop all
            </Link>
          </li>
          <Suspense fallback={null}>
            <CategoryNav variant="chip" />
          </Suspense>
          <li>
            <Link href="/serving-ideas" className="chip">
              Serving ideas
            </Link>
          </li>
          <li>
            <Link href="/track" className="chip">
              Track order
            </Link>
          </li>
        </ul>
      </nav>
      <nav aria-label="Main" className="page hidden md:block">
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
          <li>
            <Link href="/track" className={navLinkClass}>
              Track order
            </Link>
          </li>
          <li className="lg:hidden">
            <Link href="/shop#shop-q" className={navLinkClass}>
              Search
            </Link>
          </li>
        </ul>
      </nav>
    </header>
  );
}
