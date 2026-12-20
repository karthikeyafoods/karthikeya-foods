"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { act, ActionButton, Field, label, Loading, Notice, Panel, Pill, rupees, StaffForm, statusTone, text, toPaise, useCan, useStaff, useStaffData, when } from "./kit";

type Row = {
  reference: string;
  channel: string;
  externalOrderId: string | null;
  placedAt: string;
  saleDate: string | null;
  contactName: string | null;
  shipPin: string | null;
  paymentStatus: string;
  fulfilmentStatus: string;
  refundStatus: string;
  grandTotalPaise: number;
};
type Counts = Record<"to_pack" | "review" | "awaiting_payment" | "dispatched", number>;

const QUEUE_LABELS: Record<keyof Counts, string> = { to_pack: "To pack", review: "Payment review", awaiting_payment: "Awaiting payment", dispatched: "Dispatched" };
const CHANNELS = ["website", "phone", "whatsapp", "retail", "wholesale"];

export function Today() {
  const can = useCan();
  const local = useStaff().locationScope === "assigned";
  const orders = useStaffData<{ counts: Counts }>(can("orders.view") ? "/api/admin/orders?queue=to_pack" : null);
  const lots = useStaffData<{ lots: Array<{ state: string; bestBefore: string; onHand: number }> }>(can("inventory.manage") ? "/api/admin/lots" : null);
  const [soon] = useState(() => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));
  return (
    <div className="grid gap-6">
      <div>
        <p className="eyebrow">Dashboard</p>
        <h1 className="mt-1 text-3xl sm:text-4xl">Today</h1>
        <p className="mt-1 text-sm text-ink-soft">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })}</p>
      </div>
      {local && can("locations.view") && <Panel title="Your stores">
        <div className="flex flex-wrap gap-3"><Link className="btn btn-primary" href="/staff/stock">Stock by location</Link>
        {can("pos.bill") && <Link className="btn btn-secondary" href="/pos">Store billing</Link>}</div>
      </Panel>}
      {can("orders.view") ? (
        <Panel title="Order queues">
          <Loading state={orders} />
          {orders.data ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(Object.keys(QUEUE_LABELS) as Array<keyof Counts>).map((queue) => (
                <li key={queue}>
                  <Link
                    href={`/staff/orders?queue=${queue}`}
                    className={`group block rounded-xl border bg-ivory p-4 no-underline transition-all hover:-translate-y-0.5 hover:border-gold hover:shadow-[var(--shadow-card)] ${orders.data!.counts[queue] > 0 ? "border-gold/70 border-l-4 border-l-burgundy" : "border-line"}`}
                  >
                    <span className="block font-serif text-4xl text-burgundy">{orders.data!.counts[queue]}</span>
                    <span className="mt-1 flex items-center justify-between text-sm font-medium text-ink">
                      {QUEUE_LABELS[queue]}
                      <span aria-hidden="true" className="text-gold-ink transition-transform group-hover:translate-x-0.5">→</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </Panel>
      ) : null}
      {can("inventory.manage") && lots.data ? (
        <Panel title="Stock to look at">
          <ul className="grid gap-3 sm:grid-cols-3">
            {[
              [lots.data.lots.filter((lot) => lot.state === "unreleased" && lot.onHand > 0).length, "lots waiting to be released"],
              [lots.data.lots.filter((lot) => lot.state === "held").length, "lots on hold"],
              [lots.data.lots.filter((lot) => lot.state === "released" && lot.onHand > 0 && lot.bestBefore <= soon).length, "released lots within 30 days of best-before"],
            ].map(([count, text]) => (
              <li key={text} className="flex items-baseline gap-2 rounded-xl bg-ivory p-3 text-sm">
                <strong className={`font-serif text-2xl font-normal ${Number(count) > 0 ? "text-burgundy" : "text-ink-soft"}`}>{count}</strong>
                <span>{text}</span>
              </li>
            ))}
          </ul>
          <Link href="/staff/inventory" className="mt-3 inline-flex min-h-10 items-center text-sm font-semibold text-burgundy underline underline-offset-4">
            Open inventory →
          </Link>
        </Panel>
      ) : null}
      {can("reports.aggregate") ? (
        <Panel title="Results">
          <div className="flex flex-wrap gap-3">
            <Link href="/staff/reports" className="btn btn-secondary !min-h-11 !py-2 text-sm">
              Sales, margin and campaign reports
            </Link>
            {can("finance.manage") ? (
              <Link href="/staff/finance" className="btn btn-secondary !min-h-11 !py-2 text-sm">
                Payouts, invoices and costs
              </Link>
            ) : null}
          </div>
        </Panel>
      ) : null}
      {!can("locations.view") && !can("orders.view") && !can("reports.aggregate") ? <Notice>Use the menu above for the screens your role can open.</Notice> : null}
    </div>
  );
}

export function OrderSearch() {
  const [query, setQuery] = useState(() => (typeof window === "undefined" ? "" : window.location.search.replace(/^\?/, "")));
  const results = useStaffData<{ orders: Row[]; counts: Counts }>(`/api/admin/orders?${query}`);
  const params = new URLSearchParams(query);
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(query);
    if (value) next.set(key, value);
    else next.delete(key);
    const qs = next.toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
    setQuery(qs);
  };
  return (
    <div className="grid gap-5">
      <h1 className="text-3xl">Orders</h1>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Queues">
        <button type="button" className={`btn !px-3 !py-1.5 text-sm ${!params.get("queue") ? "btn-primary" : "btn-secondary"}`} onClick={() => setParam("queue", null)}>
          All
        </button>
        {(Object.keys(QUEUE_LABELS) as Array<keyof Counts>).map((queue) => (
          <button key={queue} type="button" className={`btn !px-3 !py-1.5 text-sm ${params.get("queue") === queue ? "btn-primary" : "btn-secondary"}`} onClick={() => setParam("queue", queue)}>
            {QUEUE_LABELS[queue]}
            {results.data ? ` (${results.data.counts[queue]})` : ""}
          </button>
        ))}
      </div>
      <form
        className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const next = new URLSearchParams();
          for (const key of ["q", "channel", "sku"]) if (text(form, key)) next.set(key, text(form, key));
          if (params.get("queue")) next.set("queue", params.get("queue")!);
          window.history.replaceState(null, "", `?${next}`);
          setQuery(next.toString());
        }}
      >
        <Field label="Order, channel order, customer, phone, email or PIN">
          <input className="field" name="q" defaultValue={params.get("q") ?? ""} />
        </Field>
        <Field label="Channel">
          <select className="field" name="channel" defaultValue={params.get("channel") ?? ""}>
            <option value="">Any</option>
            {CHANNELS.map((channel) => (
              <option key={channel} value={channel}>
                {channel}
              </option>
            ))}
          </select>
        </Field>
        <Field label="SKU">
          <input className="field uppercase" name="sku" defaultValue={params.get("sku") ?? ""} />
        </Field>
        <button type="submit" className="btn btn-primary !py-2.5">
          Search
        </button>
      </form>
      <Loading state={results} />
      {results.data ? (
        results.data.orders.length === 0 ? (
          <Notice>No orders match.</Notice>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-line text-ink-soft">
                <tr>
                  <th className="py-2 pr-3">Order</th>
                  <th className="pr-3">Placed</th>
                  <th className="pr-3">Channel</th>
                  <th className="pr-3">Customer</th>
                  <th className="pr-3">Payment</th>
                  <th className="pr-3">Fulfilment</th>
                  <th className="text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {results.data.orders.map((row) => (
                  <tr key={row.reference} className="border-b border-line/60">
                    <td className="py-2 pr-3">
                      <Link href={`/staff/orders/${row.reference}`} className="font-mono">
                        {row.reference}
                      </Link>
                      {row.externalOrderId ? <span className="block text-xs text-ink-soft">{row.externalOrderId}</span> : null}
                    </td>
                    <td className="pr-3">{row.saleDate ?? when(row.placedAt)}</td>
                    <td className="pr-3 capitalize">{row.channel}</td>
                    <td className="pr-3">
                      {row.contactName ?? "—"}
                      {row.shipPin ? <span className="block text-xs text-ink-soft">{row.shipPin}</span> : null}
                    </td>
                    <td className="pr-3">
                      <Pill tone={statusTone(row.paymentStatus)}>{label(row.paymentStatus)}</Pill>
                    </td>
                    <td className="pr-3">
                      <Pill tone={statusTone(row.fulfilmentStatus)}>{label(row.fulfilmentStatus)}</Pill>
                      {row.refundStatus !== "none" ? (
                        <span className="ml-1">
                          <Pill tone="bad">{label(row.refundStatus)}</Pill>
                        </span>
                      ) : null}
                    </td>
                    <td className="text-right tabular-nums">{rupees(row.grandTotalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}
    </div>
  );
}

type Detail = {
  order: Row & {
    contactEmail: string | null;
    contactPhone: string | null;
    shippingAddress: Record<string, unknown> | null;
    merchandiseGrossPaise: number;
    discountPaise: number;
    shippingPaise: number;
    taxPaise: number;
    couponCode: string | null;
    reviewReason: string | null;
    fulfilmentSource: string;
    createdAt: string;
  };
  lines: Array<{ id: string; sku: string; name: string; quantity: number; unitPricePaise: number; discountPaise: number; taxPaise: number; lots: Array<{ lotCode: string; bestBefore: string; quantity: number }> }>;
  refunds: Array<{ id: string; state: string; merchandisePaise: number; taxPaise: number; shippingPaise: number; reason: string }>;
  parcels: Array<{ carrier: string | null; trackingNumber: string | null; courierCostPaise: number | null; packagingCostPaise: number | null }>;
  plan: { picks: Array<{ orderLineId: string; sku: string; lotCode: string; bestBefore: string; quantity: number; fromHold: boolean }>; short: Array<{ sku: string; missing: number }> } | null;
  events: Array<{ at: string; kind: string; title: string; detail?: string; actor?: string | null }>;
};

export function OrderDetail() {
  const { reference } = useParams<{ reference: string }>();
  const can = useCan();
  const detail = useStaffData<Detail>(`/api/admin/orders/${encodeURIComponent(reference)}`);
  const [notice, setNotice] = useState<string | null>(null);
  const done = (message: string) => () => {
    setNotice(message);
    detail.reload();
  };
  if (!detail.data) return <Loading state={detail} />;
  const { order, lines, plan, events, refunds, parcels } = detail.data;
  const base = `/api/admin/orders/${order.reference}`;
  const dispatchable = plan != null;
  const sent = lines.flatMap((line) => line.lots.map((lot) => ({ ...lot, sku: line.sku })));
  const address = order.shippingAddress ? Object.values(order.shippingAddress).filter((value) => typeof value === "string" && value).join(", ") : null;
  const refunded = refunds.filter((refund) => refund.state !== "failed").reduce((sum, refund) => sum + refund.merchandisePaise + refund.taxPaise + refund.shippingPaise, 0);

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-mono text-3xl">{order.reference}</h1>
        <div className="flex flex-wrap gap-1.5">
          <Pill>{order.channel}</Pill>
          <Pill tone={statusTone(order.paymentStatus)}>{label(order.paymentStatus)}</Pill>
          <Pill tone={statusTone(order.fulfilmentStatus)}>{label(order.fulfilmentStatus)}</Pill>
          {order.refundStatus !== "none" ? <Pill tone="bad">{label(order.refundStatus)}</Pill> : null}
        </div>
      </div>
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      {order.paymentStatus === "late_capture_review" ? (
        <Notice tone="error">
          Payment arrived after the stock hold lapsed{order.reviewReason ? `: ${order.reviewReason}` : ""}. The owner decides whether to keep the order (when stock allows) or refund it.
        </Notice>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <Panel title="Items">
          <table className="w-full text-sm">
            <tbody>
              {lines.map((line) => (
                <tr key={line.id} className="border-b border-line/60 align-top">
                  <td className="py-2 pr-2">
                    {line.name}
                    <span className="block font-mono text-xs text-ink-soft">{line.sku}</span>
                    {line.lots.length ? <span className="block text-xs text-green">Sent from {line.lots.map((lot) => `${lot.lotCode} ×${lot.quantity}`).join(", ")}</span> : null}
                  </td>
                  <td className="pr-2 text-right tabular-nums">×{line.quantity}</td>
                  <td className="text-right tabular-nums">
                    {rupees(line.unitPricePaise * line.quantity - line.discountPaise)}
                    <span className="block text-xs text-ink-soft">incl. GST {rupees(line.taxPaise)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="mt-3 grid grid-cols-2 gap-1 text-sm">
            <dt>Items</dt>
            <dd className="text-right tabular-nums">{rupees(order.merchandiseGrossPaise)}</dd>
            {order.discountPaise ? (
              <>
                <dt>Discount {order.couponCode ? `(${order.couponCode})` : ""}</dt>
                <dd className="text-right tabular-nums">−{rupees(order.discountPaise)}</dd>
              </>
            ) : null}
            <dt>Delivery</dt>
            <dd className="text-right tabular-nums">{rupees(order.shippingPaise)}</dd>
            <dt className="font-semibold">Total</dt>
            <dd className="text-right font-semibold tabular-nums">{rupees(order.grandTotalPaise)}</dd>
            {refunded ? (
              <>
                <dt>Refunded</dt>
                <dd className="text-right tabular-nums">−{rupees(refunded)}</dd>
              </>
            ) : null}
          </dl>
        </Panel>
        <Panel title="Customer and delivery">
          <p className="text-sm">
            {order.contactName ?? "—"}
            <br />
            {order.contactPhone ?? ""} {order.contactEmail ? `· ${order.contactEmail}` : ""}
          </p>
          {address ? <p className="mt-2 text-sm">{address}</p> : null}
          <p className="mt-2 text-xs text-ink-soft">
            Fulfilment: {order.fulfilmentSource === "dispatch" ? "packed and dispatched" : order.fulfilmentSource === "counter" ? "handed over at the counter" : "no stock movement"}
          </p>
        </Panel>
      </div>

      {dispatchable && can("fulfilment.dispatch") ? (
        <Panel
          title="Pack and dispatch"
          actions={
            order.fulfilmentStatus === "unfulfilled" ? <ActionButton label="Start packing" run={() => act(`${base}/pack`)} done={done("Marked as packing.")} /> : <Pill tone="warn">packing</Pill>
          }
        >
          <p className="mb-2 text-sm text-ink-soft">Pick from these lots, earliest best-before first. Only released, in-date lots are listed.</p>
          <ul className="mb-3 grid gap-1 text-sm">
            {plan!.picks.map((pick) => (
              <li key={`${pick.orderLineId}-${pick.lotCode}`}>
                <span className="font-mono">{pick.sku}</span>: {pick.quantity} from lot <strong className="font-mono">{pick.lotCode}</strong> (best before {pick.bestBefore}){pick.fromHold ? "" : " · not held at checkout"}
              </li>
            ))}
          </ul>
          {plan!.short.length ? (
            <Notice tone="error">Not enough releasable stock: {plan!.short.map((item) => `${item.sku} short by ${item.missing}`).join(", ")}. Release a lot or receive stock before dispatch.</Notice>
          ) : (
            <StaffForm
              submitLabel="Record dispatch and email the customer"
              className="sm:grid-cols-3"
              onSubmit={async (form) => {
                const courier = toPaise(form.get("courierCost"));
                const packing = toPaise(form.get("packagingCost"));
                if (Number.isNaN(courier) || Number.isNaN(packing)) return "Enter costs in rupees, like 45 or 45.50.";
                const result = await act(`${base}/dispatch`, {
                  carrier: text(form, "carrier") || null,
                  trackingNumber: text(form, "trackingNumber") || null,
                  trackingUrl: text(form, "trackingUrl") || null,
                  courierCostPaise: courier,
                  packagingCostPaise: packing,
                });
                if (result.ok) done("Dispatched. The customer has been sent the tracking details.")();
                return result;
              }}
            >
              <Field label="Carrier">
                <input className="field" name="carrier" placeholder="e.g. India Post" />
              </Field>
              <Field label="Tracking number">
                <input className="field" name="trackingNumber" />
              </Field>
              <Field label="Tracking link (https)" hint="Optional">
                <input className="field" name="trackingUrl" type="url" />
              </Field>
              <Field label="Courier charge (₹)" hint="If known now; finance can add it later">
                <input className="field" name="courierCost" inputMode="decimal" />
              </Field>
              <Field label="Box and packing (₹)" hint="Optional">
                <input className="field" name="packagingCost" inputMode="decimal" />
              </Field>
            </StaffForm>
          )}
        </Panel>
      ) : null}

      {order.fulfilmentStatus === "dispatched" && can("fulfilment.dispatch") ? (
        <Panel title="Delivery">
          <ActionButton label="Mark delivered" run={() => act(`${base}/delivered`)} done={done("Marked delivered.")} />
        </Panel>
      ) : null}

      {parcels.length && can("finance.manage") ? (
        <Panel title="Parcel costs">
          <p className="mb-2 text-sm">
            {parcels.map((parcel) => `${parcel.carrier ?? "Parcel"}${parcel.trackingNumber ? ` ${parcel.trackingNumber}` : ""}: courier ${rupees(parcel.courierCostPaise)}, packing ${rupees(parcel.packagingCostPaise)}`).join(" · ")}
          </p>
          <StaffForm
            submitLabel="Save parcel costs"
            className="sm:grid-cols-2 sm:items-end"
            onSubmit={async (form) => {
              const courier = toPaise(form.get("courier"));
              const packing = toPaise(form.get("packing"));
              if (Number.isNaN(courier) || Number.isNaN(packing)) return "Enter costs in rupees, like 45 or 45.50.";
              const result = await act(`${base}/parcel-costs`, { courierCostPaise: courier, packagingCostPaise: packing });
              if (result.ok) done("Parcel costs saved.")();
              return result;
            }}
          >
            <Field label="Courier charge (₹)">
              <input className="field" name="courier" inputMode="decimal" defaultValue={parcels[0].courierCostPaise != null ? (parcels[0].courierCostPaise / 100).toFixed(2) : ""} />
            </Field>
            <Field label="Box and packing (₹)">
              <input className="field" name="packing" inputMode="decimal" defaultValue={parcels[0].packagingCostPaise != null ? (parcels[0].packagingCostPaise / 100).toFixed(2) : ""} />
            </Field>
          </StaffForm>
        </Panel>
      ) : null}

      {sent.length && can("fulfilment.dispatch") ? <ReturnForm base={base} sent={sent} onDone={done("Return recorded.")} /> : null}

      {can("refunds.approve") && order.paymentStatus === "late_capture_review" ? (
        <Panel title="Keep this order">
          <StaffForm
            submitLabel="Keep order and hold stock"
            onSubmit={async (form) => {
              const result = await act(`${base}/review`, { note: text(form, "note") });
              if (result.ok) done("Order kept. It is now in the packing queue.")();
              return result;
            }}
          >
            <Field label="Note for the record">
              <input className="field" name="note" required />
            </Field>
          </StaffForm>
          <p className="mt-2 text-xs text-ink-soft">If there is no stock, refund it in full below instead.</p>
        </Panel>
      ) : null}

      {can("refunds.approve") && ["paid", "late_capture_review"].includes(order.paymentStatus) && order.channel === "website" ? (
        <RefundForm reference={order.reference} lines={lines} shippingPaise={order.shippingPaise} onDone={done("Refund sent to the payment provider.")} />
      ) : null}

      {can("orders.cancel") && ["unpaid", "pending"].includes(order.paymentStatus) && order.fulfilmentStatus === "unfulfilled" ? (
        <Panel title="Cancel unpaid order">
          <StaffForm
            submitLabel="Cancel order and free stock"
            onSubmit={async (form) => {
              const result = await act(`${base}/cancel`, { reason: text(form, "reason") });
              if (result.ok) done("Order cancelled.")();
              return result;
            }}
          >
            <Field label="Reason">
              <input className="field" name="reason" required />
            </Field>
          </StaffForm>
        </Panel>
      ) : null}

      <Panel title="Timeline">
        <ol className="grid gap-2 text-sm">
          {events.map((event, index) => (
            <li key={index} className="grid gap-0.5 border-l-2 border-gold-soft pl-3 sm:grid-cols-[11rem_1fr]">
              <span className="text-xs text-ink-soft">{when(event.at)}</span>
              <span>
                <Pill>{event.kind}</Pill> {event.title}
                {event.actor ? <span className="text-ink-soft"> · {event.actor}</span> : null}
                {event.detail ? <span className="block text-xs text-ink-soft">{event.detail}</span> : null}
              </span>
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}

function ReturnForm({ base, sent, onDone }: { base: string; sent: Array<{ lotCode: string; sku: string; quantity: number }>; onDone: () => void }) {
  return (
    <Panel title="Record a return">
      <p className="mb-2 text-sm text-ink-soft">Check each pack first. Only sealed, undamaged, in-date packs go back into stock.</p>
      <StaffForm
        submitLabel="Record return"
        onSubmit={async (form) => {
          const items = sent.flatMap((lot, index) =>
            (["restock", "discard"] as const).flatMap((decision) => {
              const quantity = Number(text(form, `${decision}-${index}`) || 0);
              return quantity > 0 ? [{ lotCode: lot.lotCode, quantity, decision }] : [];
            }),
          );
          if (!items.length) return "Enter how many packs came back.";
          const result = await act(`${base}/returns`, { items, note: text(form, "note") });
          if (result.ok) onDone();
          return result;
        }}
      >
        <table className="text-sm">
          <thead className="text-ink-soft">
            <tr>
              <th className="pr-3 text-left">Lot</th>
              <th className="pr-3">Sent</th>
              <th className="pr-3">Back in stock</th>
              <th>Discard</th>
            </tr>
          </thead>
          <tbody>
            {sent.map((lot, index) => (
              <tr key={`${lot.lotCode}-${index}`}>
                <td className="pr-3 font-mono">
                  {lot.lotCode} <span className="text-xs text-ink-soft">{lot.sku}</span>
                </td>
                <td className="pr-3 text-center">{lot.quantity}</td>
                <td className="pr-3">
                  <input className="field w-20" type="number" min={0} max={lot.quantity} name={`restock-${index}`} aria-label={`Restock from ${lot.lotCode}`} />
                </td>
                <td>
                  <input className="field w-20" type="number" min={0} max={lot.quantity} name={`discard-${index}`} aria-label={`Discard from ${lot.lotCode}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Field label="What you found">
          <input className="field" name="note" required />
        </Field>
      </StaffForm>
    </Panel>
  );
}

function RefundForm({ reference, lines, shippingPaise, onDone }: { reference: string; lines: Detail["lines"]; shippingPaise: number; onDone: () => void }) {
  const [operationId, setOperationId] = useState(() => crypto.randomUUID());
  const lineTotal = lines.reduce((sum, line) => sum + line.unitPricePaise * line.quantity - line.discountPaise, 0);
  const lineTax = lines.reduce((sum, line) => sum + line.taxPaise, 0);
  return (
    <Panel title="Refund (owner)">
      <p className="mb-2 text-sm text-ink-soft">
        Amounts in rupees, GST included in the item amount. Full refund: items {rupees(lineTotal)} (GST {rupees(lineTax)}) and delivery {rupees(shippingPaise)}.
      </p>
      <StaffForm
        submitLabel="Send refund"
        className="sm:grid-cols-2"
        onSubmit={async (form) => {
          const gross = toPaise(form.get("items")) ?? 0;
          const tax = toPaise(form.get("tax")) ?? 0;
          const shipping = toPaise(form.get("shipping")) ?? 0;
          if ([gross, tax, shipping].some(Number.isNaN)) return "Use rupee amounts like 129.50.";
          if (!window.confirm(`Refund ${rupees(gross + shipping)} to the customer's payment method? This cannot be undone.`)) return null;
          const result = await act("/api/admin/refunds", { reference, operationId, merchandisePaise: gross - tax, taxPaise: tax, shippingPaise: shipping, reason: text(form, "reason") });
          if (result.ok) {
            setOperationId(crypto.randomUUID());
            onDone();
          }
          return result;
        }}
      >
        <Field label="Items, incl. GST (₹)">
          <input className="field" name="items" inputMode="decimal" />
        </Field>
        <Field label="Of which GST (₹)">
          <input className="field" name="tax" inputMode="decimal" />
        </Field>
        <Field label="Delivery (₹)">
          <input className="field" name="shipping" inputMode="decimal" />
        </Field>
        <Field label="Reason">
          <input className="field" name="reason" required />
        </Field>
      </StaffForm>
    </Panel>
  );
}
