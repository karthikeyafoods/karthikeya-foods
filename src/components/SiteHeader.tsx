import { MobileMenu } from "./MobileMenu";
import Link from "next/link";
import { Suspense } from "react";
import { BasketLink } from "./BasketLink";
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
        <form action="/shop" role="search" className="ml-auto hidden w-64 lg:block">
          <label htmlFor="site-search" className="sr-only">
            Search podis and pickles
          </label>
          <input id="site-search" name="q" type="search" placeholder="Search podis and pickles" className="field" />
        </form>
        <div className="ml-auto flex items-center gap-1 lg:ml-0">
          <Link href="/account" className="hidden min-h-12 items-center px-3 font-semibold text-burgundy hover:underline md:inline-flex">
            Account
          </Link>
          <BasketLink />
        </div>
      </div>
      <MobileMenu />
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
          <li className="sm:hidden">
            <Link href="/account" className={navLinkClass}>
              Account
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
