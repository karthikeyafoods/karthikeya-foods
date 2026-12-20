"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, removeFromBasket, setQuantity, useBasket } from "@/lib/client/basket";
import { formatInr } from "@/lib/money";
import { Alert, Totals, type Blocker, type QuoteView } from "./Summary";
import { Emblem } from "@/components/Logo";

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
      <div className="card mt-8 flex flex-col items-center px-6 py-14 text-center">
        <Emblem size={80} />
        <p className="mt-5 font-serif text-3xl text-burgundy">Your basket is empty</p>
        <p className="mt-2 max-w-sm text-ink-soft">Add a podi or two and they will wait for you here.</p>
        <Link href="/shop" className="btn btn-primary mt-7">
          Browse podis and pickles
        </Link>
      </div>
    );
  }
  const checking = pinReady && !quote && !problem;
  const packs = items.reduce((sum, item) => sum + item.quantity, 0);

  const blockerFor = (sku: string) => problem?.blockers.find((blocker) => blocker.sku === sku);
  return (
    <div className="mt-6 grid gap-6 md:grid-cols-[1fr_22rem] md:items-start md:gap-8">
      <section aria-label="Packs in your basket">
      <p className="mb-3 text-sm font-medium text-ink-soft">{packs === 1 ? "1 pack" : `${packs} packs`}</p>
      <ul className="card divide-y divide-line overflow-hidden">
        {items.map((item) => {
          const line = quote?.lines.find((entry) => entry.sku === item.sku);
          const blocker = blockerFor(item.sku);
          return (
            <li key={item.sku} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 sm:p-5">
              <div className="min-w-48 flex-1">
                <Link href={`/products/${item.slug}`} className="font-serif text-xl text-burgundy hover:underline">
                  {item.name}
                </Link>
                {line && <p className="text-sm text-ink-soft">{formatInr(line.unitPricePaise)} each</p>}
                {blocker && <p role="alert" className="mt-1 rounded-lg bg-burgundy-tint px-2 py-1 text-sm text-burgundy">{blocker.message}</p>}
              </div>
              <label className="sr-only" htmlFor={`qty-${item.sku}`}>
                Quantity of {item.name}
              </label>
              <select id={`qty-${item.sku}`} className="field w-20" value={item.quantity} onChange={(event) => setQuantity(item.sku, Number(event.target.value))}>
                {Array.from({ length: 20 }, (_, index) => index + 1).map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
              <p className="w-24 text-right text-lg font-semibold">{line ? formatInr(line.totalPaise) : checking ? <span className="skeleton ml-auto block h-5 w-16" /> : ""}</p>
              <button type="button" className="min-h-12 rounded-full px-3 text-sm font-semibold text-burgundy underline-offset-4 hover:bg-burgundy-tint hover:underline" onClick={() => removeFromBasket(item.sku)}>
                Remove<span className="sr-only"> {item.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <Link href="/shop" className="mt-4 inline-flex min-h-12 items-center font-semibold text-burgundy underline decoration-gold decoration-2 underline-offset-[6px]">
        Continue shopping
      </Link>
      </section>
      <aside className="card space-y-4 p-5 md:sticky md:top-36" aria-label="Order summary">
        <h2 className="text-2xl">Order summary</h2>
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
        {checking ? (
          <p role="status" className="flex items-center gap-2 text-sm text-ink-soft">
            <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-gold border-t-transparent" />
            Checking delivery to {pin}…
          </p>
        ) : quote ? (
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
