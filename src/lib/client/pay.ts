"use client";
/** Opens the payment window: Razorpay Checkout, or the development test panel. */
export type CheckoutParams = {
  provider: "razorpay" | "test";
  keyId: string;
  providerOrderId: string;
  amountPaise: number;
  currency: "INR";
  reference: string;
  prefill: { name: string | null; email: string | null; contact: string | null };
};

export type PaymentReport = { providerOrderId: string; paymentId: string; signature: string };

type RazorpayInstance = { open(): void; on(event: "payment.failed", handler: (response: { error?: { description?: string } }) => void): void };
type RazorpayConstructor = new (options: Record<string, unknown>) => RazorpayInstance;

let loading: Promise<RazorpayConstructor> | null = null;

function loadRazorpay(): Promise<RazorpayConstructor> {
  const existing = (window as unknown as { Razorpay?: RazorpayConstructor }).Razorpay;
  if (existing) return Promise.resolve(existing);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve((window as unknown as { Razorpay: RazorpayConstructor }).Razorpay);
    script.onerror = () => {
      loading = null;
      reject(new Error("The payment window could not load."));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export async function openRazorpay(
  params: CheckoutParams,
  handlers: { onPaid(report: PaymentReport): void; onFailed(message: string): void; onClosed(): void },
): Promise<void> {
  const Razorpay = await loadRazorpay();
  const instance = new Razorpay({
    key: params.keyId,
    order_id: params.providerOrderId,
    amount: params.amountPaise,
    currency: params.currency,
    name: "Karthikeya Foods",
    description: `Order ${params.reference}`,
    prefill: { name: params.prefill.name ?? undefined, email: params.prefill.email ?? undefined, contact: params.prefill.contact ?? undefined },
    theme: { color: "#70272B" },
    handler: (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) =>
      handlers.onPaid({ providerOrderId: response.razorpay_order_id, paymentId: response.razorpay_payment_id, signature: response.razorpay_signature }),
    modal: { ondismiss: handlers.onClosed },
  });
  instance.on("payment.failed", (response) => handlers.onFailed(response.error?.description ?? "The payment did not go through."));
  instance.open();
}
