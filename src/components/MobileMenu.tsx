"use client";

import Link from "next/link";
import { useRef } from "react";
import { MenuIcon, SearchIcon } from "./Icons";

const LINKS = { "/account": "Account", "/track": "Track order", "/serving-ideas": "Serving ideas", "/about": "Our story", "/help": "Help" };

/** Phones and small tablets: search and the less-used pages behind one Menu button. */
export function MobileMenu() {
  const box = useRef<HTMLDetailsElement>(null);
  function close() {
    if (box.current) box.current.open = false;
  }
  return (
    <details
      ref={box}
      className="kf-menu relative md:hidden"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          close();
          box.current?.querySelector("summary")?.focus();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <summary className="flex min-h-12 min-w-12 cursor-pointer items-center justify-center rounded-full text-burgundy hover:bg-burgundy-tint">
        <MenuIcon className="h-6 w-6" />
        <span className="sr-only">Menu</span>
      </summary>
      <div className="kf-menu-panel absolute right-0 top-full z-50 mt-2 grid w-[min(20rem,calc(100vw-2rem))] gap-1 rounded-2xl border border-line bg-ivory p-3 shadow-[var(--shadow-lift)]">
        <form action="/shop" role="search" className="relative mb-2" onSubmit={close}>
          <label htmlFor="menu-search" className="sr-only">
            Search podis and pickles
          </label>
          <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-soft" />
          <input id="menu-search" name="q" type="search" placeholder="Search podis and pickles" className="field !rounded-full !pl-11" />
        </form>
        {Object.entries(LINKS).map(([href, title]) => (
          <Link key={href} href={href} className="flex min-h-12 items-center rounded-xl px-3 font-semibold text-burgundy hover:bg-ivory-deep" onClick={close}>
            {title}
          </Link>
        ))}
      </div>
    </details>
  );
}
