"use client";
/**
 * The store till at /pos. Works on a counter PC, a tablet or a phone.
 *
 * - Scan or type a barcode / SKU and press Enter to add a pack; search by name.
 * - Payments: cash (with change), UPI and card (pending until the cashier
 *   confirms the money arrived, or marks it failed), split payments, and
 *   credit (store manager, named customer).
 * - Every sale carries a client key made when the cart starts. If the network
 *   drops and the cashier presses Complete again, the server returns the same
 *   bill: no second invoice, no second stock deduction.
 * - Receipts print at 58 mm, 80 mm or A4 (A4 can be saved as PDF from the print dialog).
 */
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client/basket";
import { can } from "@/lib/roles";
import { Notice, Pill, rupees, StaffContext, type Staff } from "../staff/kit";

type Counter = { id: string; code: string; name: string; locationId: string; locationName: string; locationCode: string };
type Session = {
  shift: null | { id: string; openedAt: string; openingCashPaise: number; location: { id: string; code: string; name: string }; counter: { code: string; name: string } };
  counters: Counter[];
  held: Array<{ id: string; cart: CartLine[]; totalPaise: number | null; label: string | null; createdAt: string }>;
  canDiscount: boolean;
  canManage: boolean;
};
type Item = { sku: string; barcode: string | null; name: string; nameTe: string | null; label: string | null; weightGrams: number; pricePaise: number; mrpPaise: number; inStock: number };
type CartLine = { sku: string; quantity: number; discountPaise: number };
type Payment = { method: "cash" | "upi" | "card" | "credit"; amountPaise: number; tenderedPaise?: number | null; status: "pending" | "confirmed" | "failed"; reference?: string };
type Receipt = {
  invoiceNumber: string;
  at: string;
  store: { name: string; address: string; phone: string | null; gstin: string | null };
  counter: string;
  customer: { name: string | null; phone: string | null };
  lines: Array<{ sku: string; name: string; quantity: number; unitPricePaise: number; discountPaise: number; taxPaise: number; hsnCode: string | null; taxRateBasisPoints: number | null }>;
  totalPaise: number;
  taxPaise: number;
  payments: Array<{ method: string; amountPaise: number; tenderedPaise: number | null; status: string; reference: string | null }>;
  returns: Array<{ number: string; amountPaise: number }>;
};

const newKey = () => `till-${crypto.randomUUID().replace(/-/g, "")}`;
const toPaise = (value: string) => {
  const n = Number(value.replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};
const errorOf = (data: { error?: { message: string } }) => data.error?.message ?? "Something went wrong. Try again.";

export function PosApp() {
  const router = useRouter();
  const [staff, setStaff] = useState<Staff | null>(null);
  useEffect(() => {
    api<{ staff: Staff }>("/api/staff/session").then(({ status, data }) => {
      if (status === 200) setStaff(data.staff);
      else if (data.error?.code === "password_change_required") router.replace("/staff/password");
      else router.replace(`/staff/sign-in?next=${encodeURIComponent("/pos")}`);
    });
  }, [router]);
  if (!staff) return <p className="page py-16 text-ink-soft">Checking your session…</p>;
  if (!can(staff, "pos.bill")) {
    return (
      <div className="page py-16">
        <Notice tone="error">Your role cannot use the till. Ask an owner to give you store billing access.</Notice>
        <Link href="/staff">Back to the staff portal</Link>
      </div>
    );
  }
  return (
    <StaffContext.Provider value={staff}>
      <Till staff={staff} />
    </StaffContext.Provider>
  );
}

function Till({ staff }: { staff: Staff }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    api<Session>("/api/pos/session").then(({ status, data }) => {
      if (!live) return;
      if (status === 200) setSession(data);
      else setError(errorOf(data));
    });
    return () => {
      live = false;
    };
  }, [tick]);
  const [view, setView] = useState<"sell" | "drawer" | "returns" | "day">("sell");

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b-2 border-gold/70 bg-burgundy text-ivory print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
          <div className="flex items-center gap-3">
            <Link href="/staff" className="font-serif text-lg text-ivory no-underline">
              Karthikeya Foods <span className="text-sm text-gold-soft">till</span>
            </Link>
            {session?.shift ? (
              <span className="text-sm">
                {session.shift.location.name} · {session.shift.counter.name}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>{staff.name}</span>
            {session?.shift ? (
              <nav aria-label="Till" className="flex gap-1">
                {(
                  [
                    ["sell", "Sell"],
                    ["drawer", "Drawer and shift"],
                    ...(session.canManage ? [["returns", "Returns"] as const, ["day", "Day settlement"] as const] : []),
                  ] as Array<readonly [typeof view, string]>
                ).map(([key, name]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={view === key}
                    onClick={() => setView(key)}
                    className={`min-h-10 rounded-full px-4 font-semibold transition-colors ${view === key ? "bg-ivory text-burgundy" : "border border-ivory/50 text-ivory hover:bg-ivory/15"}`}
                  >
                    {name}
                  </button>
                ))}
              </nav>
            ) : null}
          </div>
        </div>
      </header>
      <main id="main" className="flex-1 p-3 sm:p-4">
        {error ? <Notice tone="error">{error}</Notice> : null}
        {!session ? (
          <p className="text-ink-soft">Loading the till…</p>
        ) : !session.shift ? (
          <OpenShift counters={session.counters} onOpened={load} />
        ) : view === "sell" ? (
          <Sell session={session} reload={load} />
        ) : view === "drawer" ? (
          <Drawer reload={load} />
        ) : view === "returns" ? (
          <Returns />
        ) : (
          <Day locationCode={session.shift.location.code} />
        )}
      </main>
    </div>
  );
}

function OpenShift({ counters, onOpened }: { counters: Counter[]; onOpened: () => void }) {
  const [message, setMessage] = useState<string | null>(null);
  if (counters.length === 0) {
    return (
      <div className="mx-auto max-w-lg py-10">
        <Notice tone="info">There is no billing counter at a store you are assigned to. An owner can add a store and a counter under Stores and locations, and assign you to it.</Notice>
      </div>
    );
  }
  return (
    <form
      className="mx-auto grid max-w-md gap-4 py-8"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const cash = toPaise(String(form.get("cash") ?? ""));
        if (cash === null) return setMessage("Enter the opening cash in rupees.");
        const { status, data } = await api("/api/pos/shifts", { body: { counterId: form.get("counter"), openingCashPaise: cash } });
        if (status === 201) onOpened();
        else setMessage(errorOf(data));
      }}
    >
      <h1 className="text-2xl">Open a shift</h1>
      <label className="grid gap-1 text-sm">
        <span className="font-semibold">Counter</span>
        <select name="counter" className="field" required>
          {counters.map((counter) => (
            <option key={counter.id} value={counter.id}>
              {counter.locationName} · {counter.name} ({counter.code})
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-semibold">Opening cash in the drawer (₹)</span>
        <input name="cash" inputMode="decimal" className="field" required placeholder="0.00" pattern="[0-9]+(\.[0-9]{1,2})?" />
      </label>
      {message ? <Notice tone="error">{message}</Notice> : null}
      <button className="btn btn-primary">Open shift</button>
    </form>
  );
}

function Sell({ session, reload }: { session: Session; reload: () => void }) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [known, setKnown] = useState<Record<string, Item>>({});
  const [cart, setCart] = useState<CartLine[]>([]);
  const [heldId, setHeldId] = useState<string | null>(null);
  const [clientKey, setClientKey] = useState(newKey);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [customer, setCustomer] = useState({ name: "", phone: "" });
  const [message, setMessage] = useState<{ tone: "error" | "ok" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ invoiceNumber: string; changePaise: number } | null>(null);
  const search = useRef<HTMLInputElement>(null);

  const find = useCallback(async (q: string) => {
    const { status, data } = await api<{ items: Item[] }>(`/api/pos/catalogue?q=${encodeURIComponent(q)}`);
    if (status !== 200) return [];
    setKnown((prev) => ({ ...prev, ...Object.fromEntries(data.items.map((item) => [item.sku, item])) }));
    return data.items;
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void find(query).then(setItems), 200);
    return () => clearTimeout(timer);
  }, [query, find]);

  const lines = cart.map((line) => ({ ...line, item: known[line.sku] }));
  const total = lines.reduce((sum, line) => sum + (line.item ? line.item.pricePaise * line.quantity - line.discountPaise : 0), 0);
  const counted = payments.filter((p) => p.status === "confirmed").reduce((sum, p) => sum + p.amountPaise, 0);
  const due = total - counted;
  // What is not yet covered by a payment that is confirmed or still waiting (failed ones do not count).
  const open = total - payments.filter((p) => p.status !== "failed").reduce((sum, p) => sum + p.amountPaise, 0);
  const change = payments.filter((p) => p.method === "cash").reduce((sum, p) => sum + ((p.tenderedPaise ?? p.amountPaise) - p.amountPaise), 0);

  const add = (item: Item) => {
    setDone(null);
    setCart((prev) => {
      const existing = prev.find((line) => line.sku === item.sku);
      const inCart = existing?.quantity ?? 0;
      if (inCart + 1 > item.inStock) {
        setMessage({ tone: "error", text: `Only ${item.inStock} of ${item.name} on this store's shelf.` });
        return prev;
      }
      setMessage(null);
      return existing ? prev.map((line) => (line.sku === item.sku ? { ...line, quantity: line.quantity + 1 } : line)) : [...prev, { sku: item.sku, quantity: 1, discountPaise: 0 }];
    });
  };
  const setLine = (sku: string, change: Partial<CartLine>) => setCart((prev) => prev.map((line) => (line.sku === sku ? { ...line, ...change } : line)).filter((line) => line.quantity > 0));
  const reset = () => {
    setCart([]);
    setPayments([]);
    setCustomer({ name: "", phone: "" });
    setHeldId(null);
    setClientKey(newKey());
    search.current?.focus();
  };

  async function complete() {
    setBusy(true);
    setMessage(null);
    const body = {
      clientKey,
      heldBillId: heldId ?? undefined,
      cart,
      payments: payments.map((p) => ({ method: p.method, amountPaise: p.amountPaise, tenderedPaise: p.tenderedPaise ?? null, status: p.status, reference: p.reference || null })),
      customerName: customer.name || undefined,
      customerPhone: customer.phone || undefined,
    };
    const { status, data } = await api<{ invoiceNumber: string; changePaise: number }>("/api/pos/bills", { body });
    setBusy(false);
    if (status === 200 || status === 201) {
      setDone({ invoiceNumber: data.invoiceNumber, changePaise: data.changePaise });
      reset();
      reload();
      // Shelf counts changed.
      void find(query).then(setItems);
    } else if (status === 0 || status >= 500) {
      // Keep the same key: pressing Complete again cannot bill twice.
      setMessage({ tone: "error", text: "The till could not reach the server. Check the connection and press Complete again; the bill will not be charged twice." });
    } else setMessage({ tone: "error", text: errorOf(data) });
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_26rem]">
      <section aria-label="Products" className="min-w-0">
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const q = query.trim();
            if (!q) return;
            const found = await find(q);
            const exact = found.find((item) => item.barcode === q || item.sku === q.toUpperCase());
            if (exact) {
              add(exact);
              setQuery("");
            } else if (found.length === 1) {
              add(found[0]);
              setQuery("");
            } else if (found.length === 0) setMessage({ tone: "error", text: `Nothing matches “${q}”.` });
          }}
        >
          <label className="grid gap-1 text-sm">
            <span className="font-semibold">Scan a barcode, or search by name or SKU</span>
            <input ref={search} autoFocus value={query} onChange={(event) => setQuery(event.target.value)} className="field text-lg" placeholder="Scan or type, then Enter" autoComplete="off" />
          </label>
        </form>
        <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {items.map((item) => (
            <li key={item.sku}>
              <button
                type="button"
                onClick={() => add(item)}
                disabled={item.inStock === 0}
                className="grid h-full min-h-24 w-full gap-1 rounded-xl border border-line bg-white p-3 text-left shadow-sm transition-[border-color,transform] duration-100 hover:border-burgundy active:scale-[0.98] active:border-burgundy disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
              >
                <span className="font-semibold leading-tight">{item.name}</span>
                {item.nameTe ? <span lang="te" className="text-sm text-ink-soft">{item.nameTe}</span> : null}
                <span className="text-sm text-ink-soft">{item.label ?? `${item.weightGrams} g`}</span>
                <span className="flex items-center justify-between gap-1">
                  <strong className="text-lg">{rupees(item.pricePaise)}</strong>
                  <Pill tone={item.inStock === 0 ? "bad" : item.inStock < 5 ? "warn" : "good"}>{item.inStock === 0 ? "None on shelf" : `${item.inStock} on shelf`}</Pill>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {items.length === 0 ? <p className="mt-3 text-sm text-ink-soft">No products to show. A product appears here once it is published, priced, sold in store and has stock transferred to this store.</p> : null}
        {session.held.length ? (
          <div className="mt-6">
            <h2 className="text-lg">Held bills</h2>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {session.held.map((bill) => (
                <li key={bill.id} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-white/60 p-3 text-sm">
                  <span>
                    {bill.label ?? "Held bill"} · {rupees(bill.totalPaise)}
                  </span>
                  <span className="flex gap-2">
                    <button
                      type="button"
                      className="btn btn-secondary !px-3 !py-1 text-sm"
                      onClick={async () => {
                        await find("");
                        setCart(bill.cart);
                        setHeldId(bill.id);
                        setPayments([]);
                        setClientKey(newKey());
                      }}
                    >
                      Resume
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary !px-3 !py-1 text-sm"
                      onClick={async () => {
                        const reason = window.prompt("Why is this bill being voided?");
                        if (!reason) return;
                        const { status, data } = await api(`/api/pos/bills/${bill.id}/void`, { body: { reason } });
                        if (status !== 200) setMessage({ tone: "error", text: errorOf(data) });
                        if (heldId === bill.id) reset();
                        reload();
                      }}
                    >
                      Void
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section aria-label="Bill" className="grid content-start gap-3 rounded-2xl border border-line bg-white p-3 shadow-[var(--shadow-card)] sm:p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl">Bill {heldId ? <Pill tone="warn">resumed</Pill> : null}</h2>
          {cart.length ? (
            <button type="button" className="text-sm text-burgundy underline" onClick={() => confirm("Clear this bill?") && reset()}>
              Clear
            </button>
          ) : null}
        </div>
        {done ? (
          <Notice tone="ok">
            Bill {done.invoiceNumber} completed.{done.changePaise ? ` Give change ${rupees(done.changePaise)}.` : ""} <PrintButtons invoice={done.invoiceNumber} />
          </Notice>
        ) : null}
        {cart.length === 0 ? <p className="text-sm text-ink-soft">Scan or tap a product to start.</p> : null}
        <ul className="grid gap-2">
          {lines.map((line) => (
            <li key={line.sku} className="grid gap-1 border-b border-line pb-2">
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <span className="font-semibold">{line.item?.name ?? line.sku}</span>
                  <span className="block text-xs text-ink-soft">
                    {line.sku} · {line.item ? rupees(line.item.pricePaise) : "—"} each
                  </span>
                </span>
                <strong>{line.item ? rupees(line.item.pricePaise * line.quantity - line.discountPaise) : "—"}</strong>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <button type="button" aria-label={`One less ${line.item?.name ?? line.sku}`} className="h-11 w-11 rounded-full border border-line text-lg font-semibold hover:border-burgundy active:bg-burgundy-tint" onClick={() => setLine(line.sku, { quantity: line.quantity - 1 })}>
                  −
                </button>
                <span aria-live="polite" className="w-8 text-center text-lg font-semibold">
                  {line.quantity}
                </span>
                <button
                  type="button"
                  aria-label={`One more ${line.item?.name ?? line.sku}`}
                  className="h-11 w-11 rounded-full border border-line text-lg font-semibold hover:border-burgundy active:bg-burgundy-tint"
                  onClick={() => (line.item && line.quantity + 1 > line.item.inStock ? setMessage({ tone: "error", text: `Only ${line.item.inStock} on the shelf.` }) : setLine(line.sku, { quantity: line.quantity + 1 }))}
                >
                  +
                </button>
                {session.canDiscount ? (
                  <label className="ml-auto flex items-center gap-1">
                    Discount ₹
                    <input
                      className="field w-20 !py-1"
                      inputMode="decimal"
                      defaultValue={line.discountPaise ? (line.discountPaise / 100).toFixed(2) : ""}
                      onBlur={(event) => setLine(line.sku, { discountPaise: toPaise(event.target.value || "0") ?? 0 })}
                    />
                  </label>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
        {cart.length ? (
          <>
            <p className="flex items-baseline justify-between rounded-xl bg-ivory px-3 py-2">
              <span className="text-lg font-semibold">Total</span>
              <strong className="font-serif text-3xl font-normal text-burgundy">{rupees(total)}</strong>
            </p>
            <p className="text-xs text-ink-soft">Prices include GST.</p>
            <Payments total={total} due={open} payments={payments} setPayments={setPayments} canCredit={session.canManage} />
            {payments.some((p) => p.method === "credit") || session.canManage ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <input className="field" aria-label="Customer name (optional)" placeholder="Customer name (optional)" autoComplete="off" value={customer.name} onChange={(event) => setCustomer({ ...customer, name: event.target.value })} />
                <input className="field" aria-label="Customer mobile (optional)" placeholder="Mobile (optional)" inputMode="tel" autoComplete="off" value={customer.phone} onChange={(event) => setCustomer({ ...customer, phone: event.target.value })} />
              </div>
            ) : null}
            {change > 0 ? <Notice tone="info">Change to give: {rupees(change)}</Notice> : null}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`btn flex-1 text-lg ${due === 0 ? "!bg-green text-ivory hover:!bg-green/90" : "btn-primary"}`} disabled={busy || due !== 0 || payments.some((p) => p.status === "pending")} onClick={complete}>
                {busy ? "Completing…" : due === 0 ? "Complete bill" : due > 0 ? `${rupees(due)} still to pay` : `Paid ${rupees(-due)} too much`}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={async () => {
                  const label = window.prompt("A name for this held bill (optional)") ?? undefined;
                  const { status, data } = await api("/api/pos/bills/hold", { body: { cart, label } });
                  if (status === 201) {
                    if (heldId) await api(`/api/pos/bills/${heldId}/void`, { body: { reason: "Held again with changes" } });
                    reset();
                    reload();
                  } else setMessage({ tone: "error", text: errorOf(data) });
                }}
              >
                Hold
              </button>
            </div>
          </>
        ) : null}
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      </section>
    </div>
  );
}

function Payments({ total, due, payments, setPayments, canCredit }: { total: number; due: number; payments: Payment[]; setPayments: (next: Payment[]) => void; canCredit: boolean }) {
  const [method, setMethod] = useState<Payment["method"]>("cash");
  const [amount, setAmount] = useState("");
  const [tendered, setTendered] = useState("");
  const [reference, setReference] = useState("");
  const update = (index: number, change: Partial<Payment>) => setPayments(payments.map((p, i) => (i === index ? { ...p, ...change } : p)));
  const methods: Array<Payment["method"]> = canCredit ? ["cash", "upi", "card", "credit"] : ["cash", "upi", "card"];
  return (
    <div className="grid gap-2 rounded-xl bg-ivory-deep p-3">
      <h3 className="text-base font-semibold">Payment</h3>
      {payments.length ? (
        <ul className="grid gap-1 text-sm">
          {payments.map((p, index) => (
            <li key={index} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {p.method.toUpperCase()} {rupees(p.amountPaise)}
                {p.method === "cash" && p.tenderedPaise ? ` (given ${rupees(p.tenderedPaise)})` : ""}
                {p.reference ? ` · ${p.reference}` : ""} <Pill tone={p.status === "confirmed" ? "good" : p.status === "failed" ? "bad" : "warn"}>{p.status}</Pill>
              </span>
              <span className="flex gap-1">
                {p.status === "pending" ? (
                  <>
                    <button type="button" className="min-h-10 rounded-full bg-green px-4 font-semibold text-ivory" onClick={() => update(index, { status: "confirmed" })}>
                      Received
                    </button>
                    <button type="button" className="min-h-10 rounded-full border border-burgundy px-4 font-semibold text-burgundy" onClick={() => update(index, { status: "failed" })}>
                      Failed
                    </button>
                  </>
                ) : p.status === "confirmed" ? (
                  <button type="button" className="text-burgundy underline" onClick={() => setPayments(payments.filter((_, i) => i !== index))}>
                    Remove
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {due > 0 ? (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const paise = amount ? toPaise(amount) : due;
            if (!paise || paise > due) return;
            const given = method === "cash" && tendered ? toPaise(tendered) : null;
            if (given !== null && given < paise) return;
            setPayments([
              ...payments,
              { method, amountPaise: paise, tenderedPaise: given, status: method === "cash" || method === "credit" ? "confirmed" : "pending", reference: reference.trim() || undefined },
            ]);
            setAmount("");
            setTendered("");
            setReference("");
          }}
        >
          <div role="radiogroup" aria-label="Payment method" className="flex flex-wrap gap-1">
            {methods.map((m) => (
              <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => setMethod(m)} className={`min-h-11 flex-1 rounded-full px-3 text-sm font-semibold transition-colors ${method === m ? "bg-burgundy text-ivory" : "border border-line bg-white hover:border-burgundy"}`}>
                {m === "upi" ? "UPI" : m[0].toUpperCase() + m.slice(1)}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-xs font-semibold">
              Amount (₹)
              <input className="field !py-1.5" inputMode="decimal" placeholder={(due / 100).toFixed(2)} value={amount} onChange={(event) => setAmount(event.target.value)} />
            </label>
            {method === "cash" ? (
              <label className="grid gap-1 text-xs font-semibold">
                Cash given (₹)
                <input className="field !py-1.5" inputMode="decimal" value={tendered} onChange={(event) => setTendered(event.target.value)} />
              </label>
            ) : method === "upi" || method === "card" ? (
              <label className="grid gap-1 text-xs font-semibold">
                Reference (optional)
                <input className="field !py-1.5" value={reference} onChange={(event) => setReference(event.target.value)} />
              </label>
            ) : (
              <p className="text-xs text-ink-soft">The whole bill on credit. Use the approved credit account’s registered name and mobile. The available limit applies.</p>
            )}
          </div>
          <button className="btn btn-secondary !py-2">Add {method === "upi" ? "UPI" : method} payment</button>
        </form>
      ) : null}
      <p className="text-xs text-ink-soft">
        Bill {rupees(total)} · payments entered {rupees(total - due)}
      </p>
    </div>
  );
}

function PrintButtons({ invoice }: { invoice: string }) {
  return (
    <span className="mt-2 flex flex-wrap gap-2">
      {(["58", "80", "a4"] as const).map((paper) => (
        <a key={paper} className="btn btn-secondary !px-3 !py-1 text-sm" href={`/pos/receipt?invoice=${encodeURIComponent(invoice)}&paper=${paper}`} target="_blank" rel="noopener">
          Print {paper === "a4" ? "A4 / PDF" : `${paper} mm`}
        </a>
      ))}
    </span>
  );
}

function Drawer({ reload }: { reload: () => void }) {
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  return (
    <div className="mx-auto grid max-w-3xl gap-6 md:grid-cols-2">
      <form
        className="grid content-start gap-3 rounded-2xl border border-line bg-white/60 p-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const amountPaise = toPaise(String(form.get("amount") ?? ""));
          const { status, data } = await api("/api/pos/cash", { body: { kind: form.get("kind"), amountPaise, reason: form.get("reason") } });
          setMessage(status === 200 ? { tone: "ok", text: "Recorded." } : { tone: "error", text: errorOf(data) });
          if (status === 200) event.currentTarget.reset();
        }}
      >
        <h2 className="text-xl">Cash in or out</h2>
        <select name="kind" className="field">
          <option value="pay_out">Take cash out (payout)</option>
          <option value="pay_in">Put cash in (float)</option>
        </select>
        <input name="amount" className="field" inputMode="decimal" placeholder="Amount (₹)" required />
        <input name="reason" className="field" placeholder="What for?" required />
        <button className="btn btn-secondary">Record</button>
      </form>
      <form
        className="grid content-start gap-3 rounded-2xl border border-line bg-white/60 p-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const countedCashPaise = toPaise(String(form.get("counted") ?? ""));
          const { status, data } = await api<{ expectedCashPaise: number; differencePaise: number }>("/api/pos/shifts/close", { body: { countedCashPaise, note: form.get("note") || undefined } });
          if (status === 200) {
            setMessage({ tone: "ok", text: `Shift closed. Expected ${rupees(data.expectedCashPaise)}, difference ${rupees(data.differencePaise)}.` });
            reload();
          } else setMessage({ tone: "error", text: errorOf(data) });
        }}
      >
        <h2 className="text-xl">Close the shift</h2>
        <p className="text-sm text-ink-soft">Count every note and coin in the drawer. If it differs from what the till expects, say why.</p>
        <input name="counted" className="field" inputMode="decimal" placeholder="Counted cash (₹)" required />
        <textarea name="note" className="field" rows={2} placeholder="Note (needed if the count differs)" />
        <button className="btn btn-primary">Close shift</button>
      </form>
      {message ? (
        <div className="md:col-span-2">
          <Notice tone={message.tone}>{message.text}</Notice>
        </div>
      ) : null}
    </div>
  );
}

function Returns() {
  const [invoice, setInvoice] = useState("");
  const [bill, setBill] = useState<Receipt | null>(null);
  const [quantities, setQuantities] = useState<Record<string, { quantity: number; restock: boolean }>>({});
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  return (
    <div className="mx-auto grid max-w-3xl gap-4">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (event) => {
          event.preventDefault();
          const { status, data } = await api<{ receipt: Receipt }>(`/api/pos/receipt?invoice=${encodeURIComponent(invoice.trim())}`);
          setMessage(null);
          if (status === 200) {
            setBill(data.receipt);
            setQuantities({});
          } else {
            setBill(null);
            setMessage({ tone: "error", text: errorOf(data) });
          }
        }}
      >
        <label className="grid flex-1 gap-1 text-sm">
          <span className="font-semibold">Invoice number</span>
          <input className="field" value={invoice} onChange={(event) => setInvoice(event.target.value)} placeholder="e.g. TS1/2026-27/00001" required />
        </label>
        <button className="btn btn-secondary">Find bill</button>
      </form>
      {bill ? (
        <form
          className="grid gap-3 rounded-2xl border border-line bg-white/60 p-4"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const lines = Object.entries(quantities)
              .filter(([, value]) => value.quantity > 0)
              .map(([sku, value]) => ({ sku, quantity: value.quantity, restock: value.restock }));
            const { status, data } = await api<{ number: string; amountPaise: number }>("/api/pos/returns", { body: { invoiceNumber: bill.invoiceNumber, lines, refundMethod: form.get("method"), reason: form.get("reason") } });
            if (status === 201) {
              setMessage({ tone: "ok", text: `Return ${data.number}: refund ${rupees(data.amountPaise)}.` });
              setBill(null);
            } else setMessage({ tone: "error", text: errorOf(data) });
          }}
        >
          <h2 className="text-xl">Return against {bill.invoiceNumber}</h2>
          <ul className="grid gap-2">
            {bill.lines.map((line) => (
              <li key={line.sku} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  {line.name} × {line.quantity}
                </span>
                <span className="flex items-center gap-2">
                  <input
                    aria-label={`Packs of ${line.name} coming back`}
                    type="number"
                    min={0}
                    max={line.quantity}
                    className="field w-20 !py-1"
                    value={quantities[line.sku]?.quantity ?? 0}
                    onChange={(event) => setQuantities({ ...quantities, [line.sku]: { quantity: Number(event.target.value), restock: quantities[line.sku]?.restock ?? true } })}
                  />
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={quantities[line.sku]?.restock ?? true}
                      onChange={(event) => setQuantities({ ...quantities, [line.sku]: { quantity: quantities[line.sku]?.quantity ?? 0, restock: event.target.checked } })}
                    />
                    Sealed, back on shelf
                  </label>
                </span>
              </li>
            ))}
          </ul>
          {bill.returns.length ? <p className="text-sm text-ink-soft">Earlier returns: {bill.returns.map((row) => `${row.number} (${rupees(row.amountPaise)})`).join(", ")}</p> : null}
          <select name="method" className="field">
            <option value="cash">Refund in cash</option>
            <option value="upi">Refund by UPI</option>
            <option value="card">Refund to card</option>
          </select>
          <input name="reason" className="field" placeholder="Why did it come back?" required />
          <button className="btn btn-primary">Refund</button>
        </form>
      ) : null}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
    </div>
  );
}

type Settlement = {
  day: string;
  bills: number;
  salesPaise: number;
  byMethod: Record<string, number>;
  returnsPaise: number;
  refundsByMethod: Record<string, number>;
  shifts: Array<{ id: string; status: string; openedAt: string; closedAt: string | null; openingCashPaise: number; expectedCashPaise: number | null; countedCashPaise: number | null; differencePaise: number | null; note: string | null }>;
};

function Day({ locationCode }: { locationCode: string }) {
  const [day, setDay] = useState(() => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10));
  const [data, setData] = useState<Settlement | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<Settlement>(`/api/pos/settlement?location=${encodeURIComponent(locationCode)}&day=${day}`).then(({ status, data: body }) => {
      if (!live) return;
      if (status === 200) {
        setData(body);
        setError(null);
      } else setError(errorOf(body));
    });
    return () => {
      live = false;
    };
  }, [day, locationCode]);
  const rows = useMemo(() => (data ? Object.entries(data.byMethod) : []), [data]);
  return (
    <div className="mx-auto grid max-w-3xl gap-4">
      <label className="flex items-center gap-2 text-sm">
        Day
        <input type="date" className="field w-auto" value={day} onChange={(event) => setDay(event.target.value)} />
      </label>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {data ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Bills" value={String(data.bills)} />
            <Stat label="Sales" value={rupees(data.salesPaise)} />
            <Stat label="Returns" value={rupees(data.returnsPaise)} />
            <Stat label="Net" value={rupees(data.salesPaise - data.returnsPaise)} />
          </div>
          <table className="w-full text-sm">
            <caption className="text-left font-semibold">Takings by method</caption>
            <thead>
              <tr className="text-left text-ink-soft">
                <th>Method</th>
                <th className="text-right">Taken</th>
                <th className="text-right">Refunded</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([method, paise]) => (
                <tr key={method} className="border-t border-line">
                  <td>{method.toUpperCase()}</td>
                  <td className="text-right">{rupees(paise)}</td>
                  <td className="text-right">{rupees(data.refundsByMethod[method] ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="w-full text-sm">
            <caption className="text-left font-semibold">Shifts and cash counts</caption>
            <thead>
              <tr className="text-left text-ink-soft">
                <th>Opened</th>
                <th>Status</th>
                <th className="text-right">Expected</th>
                <th className="text-right">Counted</th>
                <th className="text-right">Difference</th>
              </tr>
            </thead>
            <tbody>
              {data.shifts.map((shift) => (
                <tr key={shift.id} className="border-t border-line">
                  <td>{new Date(shift.openedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}</td>
                  <td>{shift.status}</td>
                  <td className="text-right">{shift.expectedCashPaise == null ? "—" : rupees(shift.expectedCashPaise)}</td>
                  <td className="text-right">{shift.countedCashPaise == null ? "—" : rupees(shift.countedCashPaise)}</td>
                  <td className="text-right">{shift.differencePaise == null ? "—" : <Pill tone={shift.differencePaise === 0 ? "good" : "bad"}>{rupees(shift.differencePaise)}</Pill>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-white/60 p-3">
      <p className="text-xs text-ink-soft">{label}</p>
      <p className="text-lg font-semibold">{value}</p>
    </div>
  );
}

/** Printable receipt at /pos/receipt?invoice=&paper=58|80|a4. Prints itself once loaded. */
export function PrintableReceipt() {
  const [data, setData] = useState<Receipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const params = useSearchParams();
  const chosen = params.get("paper");
  const paper: "58" | "80" | "a4" = chosen === "58" || chosen === "a4" ? chosen : "80";
  const invoice = params.get("invoice") ?? "";
  const autoPrint = params.get("print") !== "0";
  useEffect(() => {
    api<{ receipt: Receipt }>(`/api/pos/receipt?invoice=${encodeURIComponent(invoice)}`).then(({ status, data: body }) => {
      if (status === 200) setData(body.receipt);
      else setError(errorOf(body));
    });
  }, [invoice]);
  useEffect(() => {
    if (data && autoPrint) setTimeout(() => window.print(), 300);
  }, [data, autoPrint]);
  if (error) return <p className="p-4">{error}</p>;
  if (!data) return <p className="p-4">Loading the receipt…</p>;
  const width = paper === "58" ? "58mm" : paper === "80" ? "80mm" : "190mm";
  const small = paper !== "a4";
  return (
    <div className="bg-white text-black" style={{ width, padding: small ? "2mm" : "10mm", fontSize: small ? (paper === "58" ? "10px" : "11px") : "13px", fontFamily: small ? "ui-monospace, monospace" : undefined }}>
      <style>{`@page { size: ${paper === "a4" ? "A4" : `${width} auto`}; margin: ${small ? "0" : "10mm"}; } body { background: #fff; } .receipt th, .receipt td { padding: ${small ? "1px 2px" : "4px 8px"}; vertical-align: top; }`}</style>
      <div style={{ textAlign: "center" }}>
        <strong style={{ fontSize: small ? "1.2em" : "1.6em" }}>Karthikeya Foods</strong>
        <div>{data.store.name}</div>
        {data.store.address ? <div>{data.store.address}</div> : null}
        {data.store.phone ? <div>Phone {data.store.phone}</div> : null}
        {data.store.gstin ? <div>GSTIN {data.store.gstin}</div> : null}
        <div style={{ marginTop: 4, fontWeight: 700 }}>{data.store.gstin ? "TAX INVOICE" : "INVOICE"}</div>
      </div>
      <div style={{ borderTop: "1px dashed #000", marginTop: 6, paddingTop: 4 }}>
        <div>Invoice {data.invoiceNumber}</div>
        <div>{new Date(data.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</div>
        <div>Counter {data.counter}</div>
        {data.customer.name ? <div>Customer {data.customer.name}</div> : null}
      </div>
      <table className="receipt" style={{ width: "100%", borderTop: "1px dashed #000", marginTop: 4, borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={{ textAlign: "left" }}>Item</th>
            <th style={{ textAlign: "right" }}>Qty</th>
            {small ? null : <th style={{ textAlign: "right" }}>Rate</th>}
            {small ? null : <th style={{ textAlign: "left" }}>HSN</th>}
            {small ? null : <th style={{ textAlign: "right" }}>GST</th>}
            <th style={{ textAlign: "right" }}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {data.lines.map((line) => (
            <tr key={line.sku}>
              <td>
                {line.name}
                {line.discountPaise ? <div>less {rupees(line.discountPaise)}</div> : null}
              </td>
              <td style={{ textAlign: "right" }}>{line.quantity}</td>
              {small ? null : <td style={{ textAlign: "right" }}>{rupees(line.unitPricePaise)}</td>}
              {small ? null : <td>{line.hsnCode ?? ""}</td>}
              {small ? null : <td style={{ textAlign: "right" }}>{line.taxRateBasisPoints == null ? "" : `${line.taxRateBasisPoints / 100}%`}</td>}
              <td style={{ textAlign: "right" }}>{rupees(line.unitPricePaise * line.quantity - line.discountPaise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ borderTop: "1px dashed #000", marginTop: 4, paddingTop: 4 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
          <span>Total</span>
          <span>{rupees(data.totalPaise)}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span>Includes GST</span>
          <span>{rupees(data.taxPaise)}</span>
        </div>
        {data.payments
          .filter((p) => p.status === "confirmed")
          .map((p, index) => (
            <div key={index} style={{ display: "flex", justifyContent: "space-between" }}>
              <span>{p.method.toUpperCase()}</span>
              <span>{rupees(p.tenderedPaise ?? p.amountPaise)}</span>
            </div>
          ))}
        {data.payments.some((p) => p.method === "cash" && p.tenderedPaise && p.tenderedPaise > p.amountPaise) ? (
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>Change</span>
            <span>{rupees(data.payments.reduce((sum, p) => sum + (p.method === "cash" && p.tenderedPaise ? p.tenderedPaise - p.amountPaise : 0), 0))}</span>
          </div>
        ) : null}
      </div>
      <p style={{ textAlign: "center", marginTop: 8 }}>Thank you for shopping with us.</p>
      <p className="print:hidden" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
          Print again
        </button>
      </p>
    </div>
  );
}
