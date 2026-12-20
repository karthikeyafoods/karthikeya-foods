"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { addToBasket } from "@/lib/client/basket";
import { formatInr } from "@/lib/money";

export type PackOption = { sku: string; label: string; pricePaise: number | null; available: number; sellable: boolean };

/** Pack and quantity picker. Only offers what can be bought now; the checkout checks again. */
export function AddToBasket({ name, slug, packs }: { name: string; slug: string; packs: PackOption[] }) {
  const buyable = packs.filter((pack) => pack.sellable && pack.available > 0);
  const [sku, setSku] = useState(buyable[0]?.sku ?? "");
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState<string | null>(null);
  const id = useId();
  const pack = buyable.find((item) => item.sku === sku);

  if (buyable.length === 0) {
    const soldOut = packs.some((item) => item.sellable);
    return (
      <div className="space-y-2">
        <button type="button" className="btn btn-primary w-full sm:w-auto" disabled aria-describedby={`${id}-note`}>
          {soldOut ? "Sold out" : "Add to basket"}
        </button>
        <p id={`${id}-note`} className="text-sm text-ink-soft">
          {soldOut ? "This pack is sold out for now. A fresh batch is on its way." : "Online ordering for this product opens soon."}
        </p>
      </div>
    );
  }

  const max = Math.min(pack?.available ?? 1, 20);
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pack) return;
        addToBasket({ sku: pack.sku, name: `${name}, ${pack.label}`, slug }, quantity);
        setAdded(`${quantity} × ${name} added to your basket.`);
      }}
    >
      {buyable.length > 1 && (
        <fieldset>
          <legend className="label">Pack</legend>
          <div className="flex flex-wrap gap-2">
            {buyable.map((item) => (
              <label
                key={item.sku}
                className="flex min-h-12 cursor-pointer items-center gap-2 rounded-full border-[1.5px] border-line bg-white px-4 font-semibold transition-colors hover:border-gold has-[:checked]:border-burgundy has-[:checked]:bg-burgundy-tint has-[:checked]:text-burgundy has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-gold"
              >
                <input type="radio" name="pack" value={item.sku} checked={sku === item.sku} onChange={() => setSku(item.sku)} className="accent-burgundy" />
                {item.label} · {formatInr(item.pricePaise)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor={`${id}-qty`} className="label">
            Quantity
          </label>
          <select id={`${id}-qty`} className="field w-24" value={quantity} onChange={(event) => setQuantity(Number(event.target.value))}>
            {Array.from({ length: max }, (_, index) => index + 1).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn-primary flex-1 sm:flex-none sm:px-8">
          Add to basket
        </button>
      </div>
      {pack && pack.available <= 5 && <p className="text-sm font-semibold text-burgundy">Only {pack.available} left.</p>}
      <p role="status" className="min-h-6 text-sm">
        {added && (
          <span key={added + quantity} className="fade-up inline-flex flex-wrap items-center gap-x-2 rounded-xl bg-green-tint px-3 py-2 text-green">
            <span aria-hidden="true">✓</span>
            {added}{" "}
            <Link href="/basket" className="font-semibold underline">
              View basket
            </Link>
          </span>
        )}
      </p>
    </form>
  );
}
