"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { addToBasket, api } from "@/lib/client/basket";
import { formatInr } from "@/lib/money";
import { Alert } from "./Summary";

type Account = {
  email: string;
  orders: Array<{ reference: string; placedAt: string; paymentStatus: string; fulfilmentStatus: string; grandTotalPaise: number }>;
  addresses: Array<{ id: string; label: string | null; line1: string; line2: string | null; city: string; state: string; pin: string }>;
  favourites: Array<{ slug: string; name: string }>;
};

type AgainLine = { sku: string; name: string; slug: string | null; quantity: number; suggestedQuantity: number; previousUnitPricePaise: number; currentUnitPricePaise: number | null; available: number; status: string };

const STATUS: Record<string, string> = { paid: "Paid", pending: "Awaiting payment", unpaid: "Awaiting payment", expired: "Payment time ran out", late_capture_review: "Being checked", failed: "Payment failed" };

export function AccountView() {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [email, setEmail] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<{ tone: "error" | "info" | "success"; text: string } | null>(null);
  const [again, setAgain] = useState<{ reference: string; lines: AgainLine[] } | null>(null);
  const [address, setAddress] = useState({ label: "", line1: "", line2: "", city: "", state: "", pin: "" });

  const load = useCallback(async () => {
    const { status, data } = await api<{ account: Account }>("/api/account");
    setAccount(status === 401 ? null : data.ok ? data.account : null);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (account === undefined) return <p className="mt-6 text-ink-soft">Loading…</p>;

  if (account === null) {
    return (
      <div className="mt-6 max-w-md space-y-4">
        <p className="text-ink-soft">Sign in with a code sent to your email. No password needed.</p>
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        {!challengeId ? (
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              const { data } = await api<{ challengeId: string; message: string }>("/api/account/code", { body: { email } });
              if (data.ok) {
                setChallengeId(data.challengeId);
                setMessage({ tone: "info", text: data.message });
              } else setMessage({ tone: "error", text: data.error?.message ?? "Something went wrong." });
            }}
          >
            <div>
              <label htmlFor="account-email" className="label">
                Email
              </label>
              <input id="account-email" type="email" className="field" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </div>
            <button type="submit" className="btn btn-primary">
              Send me a code
            </button>
          </form>
        ) : (
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              const { data } = await api("/api/account/session", { body: { challengeId, code } });
              if (data.ok) {
                setMessage(null);
                await load();
              } else setMessage({ tone: "error", text: data.error?.message ?? "Something went wrong." });
            }}
          >
            <div>
              <label htmlFor="account-code" className="label">
                6-digit code
              </label>
              <input id="account-code" className="field w-40 tracking-widest" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} required />
            </div>
            <button type="submit" className="btn btn-primary" disabled={code.length !== 6}>
              Sign in
            </button>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-10">
      <div className="flex flex-wrap items-center gap-4">
        <p>
          Signed in as <strong>{account.email}</strong>
        </p>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={async () => {
            await api("/api/account/session", { method: "DELETE" });
            setAccount(null);
            setChallengeId(null);
            setCode("");
          }}
        >
          Sign out
        </button>
      </div>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      <section aria-labelledby="orders-heading">
        <h2 id="orders-heading" className="text-2xl">
          Your orders
        </h2>
        {account.orders.length === 0 ? (
          <p className="mt-2 text-ink-soft">No orders yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {account.orders.map((order) => (
              <li key={order.reference} className="flex flex-wrap items-center gap-4 py-3">
                <Link href={`/orders/${order.reference}`} className="font-semibold text-burgundy underline">
                  {order.reference}
                </Link>
                <span className="text-ink-soft">{new Date(order.placedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</span>
                <span>{order.fulfilmentStatus === "unfulfilled" ? (STATUS[order.paymentStatus] ?? order.paymentStatus) : order.fulfilmentStatus}</span>
                <span className="ml-auto">{formatInr(order.grandTotalPaise)}</span>
                <button
                  type="button"
                  className="min-h-12 text-sm font-semibold text-burgundy underline"
                  onClick={async () => {
                    const { data } = await api<{ lines: AgainLine[] }>(`/api/account/orders/${order.reference}/buy-again`);
                    if (data.ok) setAgain({ reference: order.reference, lines: data.lines });
                  }}
                >
                  Buy again<span className="sr-only"> {order.reference}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {again && (
          <div className="mt-4 rounded-2xl border border-line bg-white/50 p-4" role="region" aria-label={`Buy again from ${again.reference}`}>
            <h3 className="font-sans font-semibold">Buy again from {again.reference}</h3>
            <p className="text-sm text-ink-soft">Prices and stock are today&apos;s. Check the changes before adding to your basket.</p>
            <ul className="mt-2 space-y-1 text-sm">
              {again.lines.map((line) => (
                <li key={line.sku}>
                  {line.quantity} × {line.name}:{" "}
                  {line.status === "unavailable"
                    ? "not available now"
                    : line.status === "limited"
                      ? `only ${line.available} available`
                      : line.status === "price_changed"
                        ? `now ${formatInr(line.currentUnitPricePaise)} (was ${formatInr(line.previousUnitPricePaise)})`
                        : `${formatInr(line.currentUnitPricePaise)}, same as before`}
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="btn btn-primary mt-3"
              disabled={again.lines.every((line) => line.suggestedQuantity === 0)}
              onClick={() => {
                for (const line of again.lines) {
                  if (line.suggestedQuantity > 0 && line.slug) addToBasket({ sku: line.sku, name: line.name, slug: line.slug }, line.suggestedQuantity);
                }
                router.push("/basket");
              }}
            >
              Add available packs to basket
            </button>
          </div>
        )}
      </section>

      <section aria-labelledby="fav-heading">
        <h2 id="fav-heading" className="text-2xl">
          Favourites
        </h2>
        {account.favourites.length === 0 ? (
          <p className="mt-2 text-ink-soft">Save products from their pages to find them here.</p>
        ) : (
          <ul className="mt-2 space-y-1">
            {account.favourites.map((favourite) => (
              <li key={favourite.slug} className="flex items-center gap-4">
                <Link href={`/products/${favourite.slug}`} className="inline-flex min-h-12 items-center text-burgundy underline">
                  {favourite.name}
                </Link>
                <button
                  type="button"
                  className="min-h-12 text-sm underline"
                  onClick={async () => {
                    await api("/api/account/favourites", { method: "DELETE", body: { slug: favourite.slug } });
                    await load();
                  }}
                >
                  Remove<span className="sr-only"> {favourite.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="addr-heading">
        <h2 id="addr-heading" className="text-2xl">
          Saved addresses
        </h2>
        <ul className="mt-2 space-y-2">
          {account.addresses.map((saved) => (
            <li key={saved.id} className="flex flex-wrap items-center gap-4">
              <span>
                {saved.label && <strong>{saved.label}: </strong>}
                {saved.line1}
                {saved.line2 ? `, ${saved.line2}` : ""}, {saved.city}, {saved.state} {saved.pin}
              </span>
              <button
                type="button"
                className="min-h-12 text-sm underline"
                onClick={async () => {
                  await api(`/api/account/addresses/${saved.id}`, { method: "DELETE" });
                  await load();
                }}
              >
                Delete<span className="sr-only"> address {saved.line1}</span>
              </button>
            </li>
          ))}
        </ul>
        <form
          className="mt-4 grid max-w-xl gap-3 sm:grid-cols-2"
          onSubmit={async (event) => {
            event.preventDefault();
            const { data } = await api("/api/account/addresses", { body: address });
            if (data.ok) {
              setAddress({ label: "", line1: "", line2: "", city: "", state: "", pin: "" });
              setMessage({ tone: "success", text: "Address saved." });
              await load();
            } else setMessage({ tone: "error", text: data.error?.message ?? "Could not save." });
          }}
        >
          <h3 className="font-sans font-semibold sm:col-span-2">Add an address</h3>
          {(
            [
              ["label", "Name for it (e.g. Home)", "off"],
              ["line1", "House and street", "address-line1"],
              ["line2", "Area or landmark", "address-line2"],
              ["city", "Town or city", "address-level2"],
              ["state", "State", "address-level1"],
              ["pin", "PIN code", "postal-code"],
            ] as const
          ).map(([field, label, autoComplete]) => (
            <div key={field}>
              <label htmlFor={`addr-${field}`} className="label">
                {label}
              </label>
              <input id={`addr-${field}`} className="field" autoComplete={autoComplete} value={address[field]} onChange={(event) => setAddress({ ...address, [field]: event.target.value })} />
            </div>
          ))}
          <button type="submit" className="btn btn-secondary sm:col-span-2 sm:justify-self-start">
            Save address
          </button>
        </form>
      </section>
    </div>
  );
}
