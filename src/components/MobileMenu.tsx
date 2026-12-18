"use client";

import Link from "next/link";
import { useRef } from "react";

export function MobileMenu() {
  const box = useRef<HTMLDetailsElement>(null);
  function close() {
    if (box.current) box.current.open = false;
  }
  return (
    <nav aria-label="Mobile navigation" className="page flex items-center justify-between border-t border-line text-sm font-semibold text-burgundy md:hidden">
      <Link className="py-4" href="/shop" onClick={close}>Shop all</Link>
      <Link className="py-4" href="/shop#shop-q" onClick={close}>Search</Link>
      <Link className="py-4" href="/track" onClick={close}>Track order</Link>
      <details ref={box} className="relative" onKeyDown={event => {
        if (event.key === "Escape") {
          close();
          box.current?.querySelector("summary")?.focus();
        }
      }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}>
        <summary className="cursor-pointer py-4">Menu</summary>
        <div className="absolute right-0 z-30 grid w-56 gap-1 rounded-xl border border-line bg-ivory p-3 shadow-xl">
          {Object.entries({ "/account": "Account", "/serving-ideas": "Serving ideas", "/about": "Our story", "/help": "Help" }).map(([href, title]) =>
            <Link key={href} href={href} className="rounded-lg px-3 py-3 hover:bg-ivory-deep" onClick={close}>{title}</Link>
          )}
        </div>
      </details>
    </nav>
  );
}
