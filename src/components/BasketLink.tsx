"use client";
import Link from "next/link";
import { useBasket } from "@/lib/client/basket";

export function BasketLink() {
  const count = useBasket().reduce((sum, item) => sum + item.quantity, 0);
  return (
    <Link href="/basket" className="btn btn-secondary px-4" aria-label={`Basket, ${count} ${count === 1 ? "pack" : "packs"}`}>
      Basket
      <span aria-hidden="true" className="min-w-6 rounded-full bg-burgundy px-1.5 text-center text-sm text-ivory">
        {count}
      </span>
    </Link>
  );
}
