"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, orderTokenFor } from "@/lib/client/basket";
import { openRazorpay, type CheckoutParams, type PaymentReport } from "@/lib/client/pay";
import { formatInr } from "@/lib/money";
import { Alert, Totals } from "./Summary";

type Order = {
  reference: string;
  placedAt: string;
  paymentStatus: string;
  fulfilmentStatus: string;
  refundStatus: string;
  holdExpiresAt: string | null;
  canPay: boolean;
  lastPaymentError: string | null;
  lines: Array<{ sku: string; name: string; quantity: number; unitPricePaise: number; discountPaise: number; totalPaise: number }>;
  merchandiseGrossPaise: number;
  discountPaise: number;
  shippingPaise: number;
  taxPaise: number;
  grandTotalPaise: number;
  contactName: string | null;
  shippingAddress: { line1?: string; line2?: string | null; city?: string; state?: string; pin?: string } | null;
  shipments: Array<{ carrier: string | null; trackingNumber: string | null; trackingUrl: string | null; dispatchedAt: string }>;
};

const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

function headline(order: Order): { title: string; body: string; tone: "success" | "info" | "error" } {
  if (order.fulfilmentStatus === "dispatched") return { title: "On its way", body: "Your order has left our kitchen.", tone: "success" };
  if (order.fulfilmentStatus === "delivered") return { title: "Delivered", body: "We hope you enjoy it.", tone: "success" };
  if (order.fulfilmentStatus === "cancelled") return { title: "Cancelled", body: "This order was cancelled.", tone: "info" };
  switch (order.paymentStatus) {
    case "paid":
      return { title: "Thank you, your order is confirmed", body: "We will email you when it is packed and dispatched.", tone: "success" };
    case "late_capture_review":
      return { title: "Payment received, we are checking your order", body: "Your payment reached us after the packs were released. We will contact you shortly; you will not lose your money.", tone: "info" };
    case "expired":
      return { title: "Payment time ran out", body: "Nothing was charged. You can still pay now if the packs are available.", tone: "info" };
    default:
      return {
        title: "Waiting for payment",
        body: order.holdExpiresAt ? `Your packs are held until ${time(order.holdExpiresAt)}.` : "Pay to confirm your order.",
        tone: "info",
      };
  }
}

export function OrderView({ reference, startPayment }: { reference: string; startPayment: boolean }) {
  const [order, setOrder] = useState<Order | null>(null);
  const [missing, setMissing] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "info" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [testPayment, setTestPayment] = useState<CheckoutParams | null>(null);
  const started = useRef(false);
  const headers = useCallback((): Record<string, string> => {
    const token = orderTokenFor(reference);
    return token ? { "x-order-token": token } : {};
  }, [reference]);

  const load = useCallback(async () => {
    const { status, data } = await api<{ order: Order }>(`/api/orders/${reference}`, { headers: headers() });
    if (status === 404) setMissing(true);
    else if (data.ok) setOrder(data.order);
    return data.ok ? data.order : null;
  }, [reference, headers]);

  const check = useCallback(
    async (quiet = false) => {
      const { data } = await api<{ order: Order; processing: boolean }>(`/api/orders/${reference}/payment/check`, { body: {}, headers: headers() });
      if (data.ok) {
        setOrder(data.order);
        if (data.processing) setMessage({ tone: "info", text: "Your bank has approved the payment and it is being confirmed. This page will update." });
        else if (!quiet && data.order.paymentStatus !== "paid") setMessage({ tone: "info", text: "We have not received a payment for this order yet." });
        else if (data.order.paymentStatus === "paid") setMessage(null);
        return data;
      }
      setMessage({ tone: "error", text: data.error?.message ?? "Could not check right now." });
      return null;
    },
    [reference, headers],
  );

  const confirm = useCallback(
    async (report: PaymentReport) => {
      setMessage({ tone: "info", text: "Confirming your payment…" });
      const { data } = await api<{ order: Order; processing: boolean }>(`/api/orders/${reference}/payment/confirm`, { body: report, headers: headers() });
      if (!data.ok) {
        setMessage({ tone: "error", text: data.error?.message ?? "We could not confirm the payment. Use Check payment status." });
        return;
      }
      setOrder(data.order);
      if (!data.processing) {
        setMessage(null);
        return;
      }
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const result = await check(true);
        if (result && !result.processing && result.order.paymentStatus === "paid") return;
      }
    },
    [reference, headers, check],
  );

  const open = useCallback(
    async (params: CheckoutParams) => {
      if (params.provider === "test") {
        setTestPayment(params);
        return;
      }
      try {
        await openRazorpay(params, {
          onPaid: (report) => void confirm(report),
          onFailed: (text) => setMessage({ tone: "error", text: `${text} You can try again; your packs are still held.` }),
          onClosed: () => void check(true),
        });
      } catch {
        setMessage({ tone: "error", text: "The payment window could not open. Check your connection and press Pay now." });
      }
    },
    [confirm, check],
  );

  const pay = useCallback(async () => {
    setBusy(true);
    setMessage(null);
    const { data } = await api<{ order: Order; payment: CheckoutParams | null }>(`/api/orders/${reference}/payment`, { body: {}, headers: headers() });
    setBusy(false);
    const details = data.error?.details as { order?: Order } | undefined;
    if (data.ok) {
      setOrder(data.order);
      if (data.payment) await open(data.payment);
    } else {
      if (details?.order) setOrder(details.order);
      setMessage({ tone: "error", text: data.error?.message ?? "Something went wrong." });
    }
  }, [reference, headers, open]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const loaded = await load();
      if (!loaded || !startPayment || !loaded.canPay) return;
      const stored = window.sessionStorage.getItem(`kf-pay:${reference}`);
      window.sessionStorage.removeItem(`kf-pay:${reference}`);
      window.history.replaceState(null, "", `/orders/${reference}`);
      if (stored) await open(JSON.parse(stored) as CheckoutParams);
      else await pay();
    })();
  }, [load, open, pay, reference, startPayment]);

  if (missing) {
    return (
      <div className="mt-6 space-y-4">
        <p className="text-lg">We could not open order {reference} on this device.</p>
        <Link href={`/track?reference=${encodeURIComponent(reference)}`} className="btn btn-primary">
          Track it with your email or mobile
        </Link>
      </div>
    );
  }
  if (!order) return <p className="mt-6 text-ink-soft">Loading your order…</p>;

  const head = headline(order);
  const address = order.shippingAddress;
  return (
    <div className="mt-6 grid gap-8 md:grid-cols-[1fr_20rem]">
      <div className="space-y-6">
        <Alert tone={head.tone}>
          <p className="text-lg font-semibold">{head.title}</p>
          <p>{head.body}</p>
        </Alert>
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        {order.canPay && order.lastPaymentError && !message && <Alert>Your last payment attempt did not go through: {order.lastPaymentError}</Alert>}

        {order.canPay && (
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn btn-primary" onClick={pay} disabled={busy}>
              {busy ? "Opening…" : `Pay now ${formatInr(order.grandTotalPaise)}`}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void check()}>
              Check payment status
            </button>
          </div>
        )}

        {testPayment && (
          <div className="rounded-2xl border-2 border-dashed border-gold p-4">
            <p className="font-semibold">Test payment (development only, no real money)</p>
            <p className="text-sm text-ink-soft">Razorpay keys are not set, so this stands in for the payment window.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {(["captured", "failed"] as const).map((outcome) => (
                <button
                  key={outcome}
                  type="button"
                  className="btn btn-secondary"
                  onClick={async () => {
                    setTestPayment(null);
                    const { data } = await api<PaymentReport>(`/api/orders/${reference}/test-payment`, { body: { outcome }, headers: headers() });
                    if (outcome === "captured" && data.ok) await confirm(data);
                    else await check(true);
                  }}
                >
                  {outcome === "captured" ? "Simulate a successful payment" : "Simulate a declined payment"}
                </button>
              ))}
            </div>
          </div>
        )}

        {order.shipments.length > 0 && (
          <section aria-labelledby="shipping-heading">
            <h2 id="shipping-heading" className="text-2xl">
              Delivery
            </h2>
            <ul className="mt-2 space-y-2">
              {order.shipments.map((shipment, index) => (
                <li key={index}>
                  Dispatched {time(shipment.dispatchedAt)}
                  {shipment.carrier && ` with ${shipment.carrier}`}
                  {shipment.trackingNumber && `, tracking number ${shipment.trackingNumber}`}
                  {shipment.trackingUrl && (
                    <>
                      {" "}
                      <a href={shipment.trackingUrl} className="text-burgundy underline" rel="noopener noreferrer" target="_blank">
                        Track with the courier
                      </a>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="items-heading">
          <h2 id="items-heading" className="text-2xl">
            Items
          </h2>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {order.lines.map((line) => (
              <li key={line.sku} className="flex justify-between gap-4 py-3">
                <span>
                  {line.quantity} × {line.name}
                </span>
                <span>{formatInr(line.totalPaise)}</span>
              </li>
            ))}
          </ul>
        </section>

        {address && (
          <section aria-labelledby="address-heading">
            <h2 id="address-heading" className="text-2xl">
              Delivering to
            </h2>
            <address className="mt-2 not-italic text-ink-soft">
              {order.contactName}
              <br />
              {address.line1}
              {address.line2 ? `, ${address.line2}` : ""}
              <br />
              {address.city}, {address.state} {address.pin}
            </address>
          </section>
        )}
      </div>
      <aside className="space-y-3 self-start rounded-2xl border border-line bg-white/50 p-4" aria-label="Order total">
        <p className="text-sm text-ink-soft">
          Order {order.reference}
          <br />
          Placed {time(order.placedAt)}
        </p>
        <Totals totals={order} />
        {order.refundStatus !== "none" && <p className="text-sm">Refund: {order.refundStatus === "full" ? "refunded in full" : "partly refunded"}.</p>}
      </aside>
    </div>
  );
}
