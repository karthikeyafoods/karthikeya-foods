"use client";
import Link from "next/link";
import { useBasket } from "@/lib/client/basket";
import { BagIcon } from "./Icons";

export function BasketLink() {
  const count = useBasket().reduce((sum, item) => sum + item.quantity, 0);
  return (
    <Link
      href="/basket"
      className="relative inline-flex min-h-12 items-center gap-2 rounded-full border-[1.5px] border-burgundy px-3.5 font-semibold text-burgundy transition-colors hover:bg-burgundy-tint sm:px-4"
      aria-label={`Basket, ${count} ${count === 1 ? "pack" : "packs"}`}
    >
      <BagIcon className="h-5 w-5" />
      <span className="hidden sm:inline">Basket</span>
      {/* key: the badge pops whenever the count changes. */}
      <span key={count} aria-hidden="true" className={`min-w-6 rounded-full px-1.5 text-center text-sm leading-6 ${count ? "pop bg-burgundy text-ivory" : "bg-ivory-deep text-ink-soft"}`}>
        {count}
      </span>
    </Link>
  );
}
