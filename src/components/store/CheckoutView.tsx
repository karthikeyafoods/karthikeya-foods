"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, clearBasket, saveOrderToken, useBasket } from "@/lib/client/basket";
import type { CheckoutParams } from "@/lib/client/pay";
import { formatInr } from "@/lib/money";
import { Alert, Totals, type Blocker, type QuoteView } from "./Summary";

const FORM_KEY = "kf-checkout";
const KEY_KEY = "kf-checkout-key";

type Form = { name: string; email: string; phone: string; line1: string; line2: string; city: string; state: string; pin: string; couponCode: string };
const EMPTY: Form = { name: "", email: "", phone: "", line1: "", line2: "", city: "", state: "", pin: "", couponCode: "" };

type SavedAddress = { id: string; label: string | null; line1: string; line2: string | null; city: string; state: string; pin: string; phone: string | null };

function checkoutKey(): string {
  let key = window.sessionStorage.getItem(KEY_KEY);
  if (!key) {
    key = crypto.randomUUID();
    window.sessionStorage.setItem(KEY_KEY, key);
  }
  return key;
}

export function CheckoutView() {
  const router = useRouter();
  const items = useBasket();
  const [form, setForm] = useState<Form>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [quote, setQuote] = useState<QuoteView | null>(null);
  const [error, setError] = useState<{ message: string; blockers?: Blocker[]; fields?: Record<string, string> } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SavedAddress[]>([]);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stored = window.sessionStorage.getItem(FORM_KEY);
    const pin = window.sessionStorage.getItem("kf-pin") ?? "";
    // Restore what the customer typed (kept for this tab only) after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm({ ...EMPTY, pin, ...(stored ? (JSON.parse(stored) as Partial<Form>) : {}) });
    setLoaded(true);
    api<{ account: { email: string; addresses: SavedAddress[] } }>("/api/account").then(({ data }) => {
      if (!data.ok) return;
      setSaved(data.account.addresses);
      setForm((current) => (current.email ? current : { ...current, email: data.account.email }));
    });
  }, []);

  useEffect(() => {
    if (loaded) window.sessionStorage.setItem(FORM_KEY, JSON.stringify(form));
  }, [form, loaded]);

  const lines = items.map(({ sku, quantity }) => ({ sku, quantity }));
  const linesKey = JSON.stringify(lines);
  useEffect(() => {
    if (!loaded || !/^\d{6}$/.test(form.pin) || lines.length === 0) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const { data } = await api<QuoteView>("/api/checkout/quote", { body: { pin: form.pin, lines, couponCode: form.couponCode || undefined } });
      if (cancelled) return;
      if (data.ok) {
        setQuote(data);
        setError(null);
      } else {
        setQuote(null);
        setError({ message: data.error?.message ?? "Something went wrong.", blockers: data.error?.details?.blockers as Blocker[] | undefined });
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, form.pin, form.couponCode, linesKey]);

  if (loaded && items.length === 0) {
    return (
      <div className="mt-6 space-y-4">
        <p className="text-lg">Your basket is empty.</p>
        <Link href="/shop" className="btn btn-primary">
          Browse podis and pickles
        </Link>
      </div>
    );
  }

  const set = (field: keyof Form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [field]: event.target.value });
  const fieldError = (field: string) => error?.fields?.[field];

  async function placeOrder(event: React.FormEvent) {
    event.preventDefault();
    if (!quote || busy) return;
    setBusy(true);
    setNotice(null);
    const { data } = await api<{ order: { reference: string }; orderToken: string; payment: CheckoutParams | null; paymentError: string | null }>("/api/orders", {
      headers: { "idempotency-key": checkoutKey() },
      body: {
        lines,
        pin: form.pin,
        couponCode: form.couponCode || undefined,
        quoteVersion: quote.quoteVersion,
        contact: { name: form.name, email: form.email, phone: form.phone },
        address: { line1: form.line1, line2: form.line2, city: form.city, state: form.state },
      },
    });
    setBusy(false);
    if (data.ok) {
      saveOrderToken(data.order.reference, data.orderToken);
      if (data.payment) window.sessionStorage.setItem(`kf-pay:${data.order.reference}`, JSON.stringify(data.payment));
      window.sessionStorage.removeItem(KEY_KEY);
      clearBasket();
      router.push(`/orders/${data.order.reference}?pay=1`);
      return;
    }
    const code = data.error?.code;
    if (code === "quote_changed" && data.error?.details?.quote) {
      setQuote(data.error.details.quote as QuoteView);
      setNotice("Your total changed since you opened checkout. Please check it and pay again.");
    } else if (code === "idempotency_conflict") {
      window.sessionStorage.removeItem(KEY_KEY);
      setNotice("Your order details changed. Please press Pay again.");
    } else {
      setError({ message: data.error?.message ?? "Something went wrong.", blockers: data.error?.details?.blockers as Blocker[] | undefined, fields: data.error?.details?.fields as Record<string, string> | undefined });
      window.setTimeout(() => errorRef.current?.focus(), 0);
    }
  }

  return (
    <form onSubmit={placeOrder} className="mt-6 grid gap-8 md:grid-cols-[1fr_20rem]" noValidate>
      <div className="space-y-8">
        <fieldset className="space-y-4">
          <legend className="text-2xl">Contact</legend>
          <Field id="name" label="Full name" autoComplete="name" value={form.name} onChange={set("name")} error={fieldError("name")} />
          <Field id="email" label="Email" type="email" autoComplete="email" value={form.email} onChange={set("email")} error={fieldError("email")} hint="We send your order confirmation here." />
          <Field id="phone" label="Mobile number" type="tel" autoComplete="tel-national" inputMode="tel" value={form.phone} onChange={set("phone")} error={fieldError("phone")} hint="10 digits, for the courier." />
        </fieldset>
        <fieldset className="space-y-4">
          <legend className="text-2xl">Delivery address</legend>
          {saved.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {saved.map((address) => (
                <button
                  key={address.id}
                  type="button"
                  className="btn btn-secondary text-sm"
                  onClick={() => setForm({ ...form, line1: address.line1, line2: address.line2 ?? "", city: address.city, state: address.state, pin: address.pin, phone: form.phone || address.phone?.replace("+91", "") || "" })}
                >
                  Use {address.label ?? address.line1}
                </button>
              ))}
            </div>
          )}
          <Field id="line1" label="House and street" autoComplete="address-line1" value={form.line1} onChange={set("line1")} error={fieldError("line1")} />
          <Field id="line2" label="Area or landmark (optional)" autoComplete="address-line2" value={form.line2} onChange={set("line2")} error={fieldError("line2")} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="city" label="Town or city" autoComplete="address-level2" value={form.city} onChange={set("city")} error={fieldError("city")} />
            <Field id="state" label="State" autoComplete="address-level1" value={form.state} onChange={set("state")} error={fieldError("state")} />
          </div>
          <Field
            id="pin"
            label="PIN code"
            autoComplete="postal-code"
            inputMode="numeric"
            maxLength={6}
            value={form.pin}
            onChange={(event) => setForm({ ...form, pin: event.target.value.replace(/\D/g, "") })}
          />
        </fieldset>
      </div>

      <aside className="space-y-4 self-start rounded-2xl border border-line bg-white/50 p-4" aria-label="Order summary">
        <h2 className="text-2xl">Your order</h2>
        <ul className="space-y-1 text-sm">
          {items.map((item) => {
            const line = quote?.lines.find((entry) => entry.sku === item.sku);
            return (
              <li key={item.sku} className="flex justify-between gap-2">
                <span>
                  {item.quantity} × {item.name}
                </span>
                <span>{line ? formatInr(line.totalPaise) : ""}</span>
              </li>
            );
          })}
        </ul>
        <div>
          <label htmlFor="coupon" className="label">
            Offer code (optional)
          </label>
          <input id="coupon" className="field uppercase" value={form.couponCode} onChange={set("couponCode")} autoComplete="off" />
          {quote?.coupon && (
            <p className={`mt-1 text-sm ${quote.coupon.applied ? "text-green" : "text-burgundy"}`} role="status">
              {quote.coupon.applied ? `${quote.coupon.code} applied.` : quote.coupon.message}
            </p>
          )}
        </div>
        {notice && <Alert tone="info">{notice}</Alert>}
        {error && (
          <div ref={errorRef} tabIndex={-1}>
            <Alert>
              <p>{error.message}</p>
              {error.blockers && error.blockers.length > 0 && (
                <ul className="mt-1 list-disc pl-4">
                  {error.blockers.map((blocker) => (
                    <li key={blocker.sku}>{blocker.message}</li>
                  ))}
                </ul>
              )}
              {error.blockers && error.blockers.length > 0 && (
                <Link href="/basket" className="mt-2 inline-block font-semibold underline">
                  Change your basket
                </Link>
              )}
            </Alert>
          </div>
        )}
        {quote ? <Totals totals={quote} /> : !error && <p className="text-sm text-ink-soft">Enter your PIN code to see delivery and the total.</p>}
        <button type="submit" className="btn btn-primary w-full" disabled={!quote || busy}>
          {busy ? "Placing order…" : quote ? `Pay ${formatInr(quote.grandTotalPaise)}` : "Pay"}
        </button>
        <p className="text-xs text-ink-soft">Your packs are held for you while you pay. Payments are handled securely by Razorpay.</p>
      </aside>
    </form>
  );
}

function Field({ id, label, hint, error, ...input }: { id: string; label: string; hint?: string; error?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mb-1 text-sm text-ink-soft">
          {hint}
        </p>
      )}
      <input id={id} name={id} className="field" aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...input} />
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm text-burgundy">
          {error}
        </p>
      )}
    </div>
  );
}
