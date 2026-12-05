"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, removeFromBasket, setQuantity, useBasket } from "@/lib/client/basket";
import { formatInr } from "@/lib/money";
import { Alert, Totals, type Blocker, type QuoteView } from "./Summary";

const PIN_KEY = "kf-pin";

export function BasketView() {
  const items = useBasket();
  const [pin, setPin] = useState("");
  const [quoteState, setQuote] = useState<QuoteView | null>(null);
  const [problemState, setProblem] = useState<{ message: string; blockers: Blocker[] } | null>(null);

  useEffect(() => {
    // Read once after hydration; the basket page has no server-rendered PIN.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPin(window.sessionStorage.getItem(PIN_KEY) ?? "");
  }, []);

  useEffect(() => {
    if (!/^\d{6}$/.test(pin) || items.length === 0) return;
    window.sessionStorage.setItem(PIN_KEY, pin);
    let cancelled = false;
    api<QuoteView>("/api/checkout/quote", { body: { pin, lines: items.map(({ sku, quantity }) => ({ sku, quantity })) } }).then(({ data }) => {
      if (cancelled) return;
      if (data.ok) {
        setQuote(data);
        setProblem(null);
      } else {
        setQuote(null);
        setProblem({ message: data.error?.message ?? "Something went wrong.", blockers: (data.error?.details?.blockers as Blocker[]) ?? [] });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pin, items]);

  const pinReady = /^\d{6}$/.test(pin);
  const quote = pinReady ? quoteState : null;
  const problem = pinReady ? problemState : null;

  if (items.length === 0) {
    return (
      <div className="mt-6 space-y-4">
        <p className="text-lg">Your basket is empty.</p>
        <Link href="/shop" className="btn btn-primary">
          Browse podis and pickles
        </Link>
      </div>
    );
  }

  const blockerFor = (sku: string) => problem?.blockers.find((blocker) => blocker.sku === sku);
  return (
    <div className="mt-6 grid gap-8 md:grid-cols-[1fr_20rem]">
      <ul className="divide-y divide-line border-y border-line">
        {items.map((item) => {
          const line = quote?.lines.find((entry) => entry.sku === item.sku);
          const blocker = blockerFor(item.sku);
          return (
            <li key={item.sku} className="flex flex-wrap items-center gap-4 py-4">
              <div className="min-w-48 flex-1">
                <Link href={`/products/${item.slug}`} className="font-semibold hover:text-burgundy hover:underline">
                  {item.name}
                </Link>
                {line && <p className="text-sm text-ink-soft">{formatInr(line.unitPricePaise)} each</p>}
                {blocker && <p className="text-sm text-burgundy">{blocker.message}</p>}
              </div>
              <label className="sr-only" htmlFor={`qty-${item.sku}`}>
                Quantity of {item.name}
              </label>
              <select id={`qty-${item.sku}`} className="field w-20" value={item.quantity} onChange={(event) => setQuantity(item.sku, Number(event.target.value))}>
                {Array.from({ length: 20 }, (_, index) => index + 1).map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
              <p className="w-24 text-right font-semibold">{line ? formatInr(line.totalPaise) : ""}</p>
              <button type="button" className="min-h-12 px-2 text-sm text-burgundy underline" onClick={() => removeFromBasket(item.sku)}>
                Remove<span className="sr-only"> {item.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <aside className="space-y-4 rounded-2xl border border-line bg-white/50 p-4" aria-label="Order summary">
        <div>
          <label htmlFor="basket-pin" className="label">
            Delivery PIN code
          </label>
          <input
            id="basket-pin"
            className="field"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
            placeholder="6-digit PIN code"
          />
        </div>
        {problem && <Alert>{problem.message}</Alert>}
        {quote ? (
          <>
            {quote.delivery?.etaDays && <p className="text-sm text-ink-soft">Delivery in about {quote.delivery.etaDays} days.</p>}
            <Totals totals={quote} />
            <Link href="/checkout" className="btn btn-primary w-full">
              Checkout
            </Link>
          </>
        ) : (
          !problem && <p className="text-sm text-ink-soft">Enter your PIN code to see delivery and the total.</p>
        )}
      </aside>
    </div>
  );
}
