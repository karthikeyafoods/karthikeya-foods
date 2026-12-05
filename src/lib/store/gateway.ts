/**
 * Payment provider. Razorpay in staging (test keys) and production (live
 * keys); a built-in test gateway in development and automated tests when no
 * keys are set. Staging/production without keys has no gateway, so checkout
 * says online payment is unavailable rather than pretending.
 *
 * Razorpay setup: enable automatic capture on the account, and point a
 * webhook at /api/hooks/payments for payment.captured, payment.failed,
 * order.paid, refund.processed and refund.failed.
 */
import { createHmac, randomBytes } from "node:crypto";
import { env } from "../env";
import { safeEqual } from "./common";

export type GatewayPayment = {
  id: string;
  orderId: string;
  amountPaise: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  errorDescription: string | null;
};

export type GatewayRefund = {
  id: string;
  paymentId: string;
  amountPaise: number;
  status: "pending" | "processed" | "failed";
  operationId: string | null;
};

export interface PaymentGateway {
  readonly name: "razorpay" | "test";
  /** Public key for the browser checkout. */
  readonly keyId: string;
  createOrder(input: { amountPaise: number; receipt: string; notes: Record<string, string> }): Promise<{ id: string }>;
  fetchOrderPayments(providerOrderId: string): Promise<GatewayPayment[]>;
  refund(input: { paymentId: string; amountPaise: number; operationId: string }): Promise<GatewayRefund>;
  findRefund(paymentId: string, operationId: string): Promise<GatewayRefund | null>;
  verifyCheckoutSignature(input: { providerOrderId: string; paymentId: string; signature: string }): boolean;
  verifyWebhook(rawBody: string, signature: string): boolean;
}

export class GatewayError extends Error {}

function hmacHex(secret: string, value: string): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

// ---------------------------------------------------------------- Razorpay

type RazorpayPayment = { id: string; order_id: string; amount: number; currency: string; status: GatewayPayment["status"]; error_description?: string | null };
type RazorpayRefund = { id: string; payment_id: string; amount: number; status: GatewayRefund["status"]; notes?: Record<string, string> | [] };

function fromRazorpayPayment(row: RazorpayPayment): GatewayPayment {
  return { id: row.id, orderId: row.order_id, amountPaise: row.amount, currency: row.currency, status: row.status, errorDescription: row.error_description ?? null };
}

function fromRazorpayRefund(row: RazorpayRefund): GatewayRefund {
  const notes = Array.isArray(row.notes) ? {} : (row.notes ?? {});
  return { id: row.id, paymentId: row.payment_id, amountPaise: row.amount, status: row.status, operationId: notes.operation_id ?? null };
}

export class RazorpayGateway implements PaymentGateway {
  readonly name = "razorpay" as const;
  constructor(
    readonly keyId: string,
    private readonly keySecret: string,
    private readonly webhookSecret: string,
    private readonly baseUrl = "https://api.razorpay.com/v1",
  ) {}

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64")}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await response.json().catch(() => ({}))) as { error?: { description?: string } };
    if (!response.ok) throw new GatewayError(`Razorpay ${method} ${path.split("/")[1]} failed (${response.status}): ${data.error?.description ?? "no detail"}`);
    return data as T;
  }

  async createOrder(input: { amountPaise: number; receipt: string; notes: Record<string, string> }) {
    const order = await this.call<{ id: string }>("POST", "/orders", { amount: input.amountPaise, currency: "INR", receipt: input.receipt.slice(0, 40), notes: input.notes });
    return { id: order.id };
  }

  async fetchOrderPayments(providerOrderId: string) {
    const list = await this.call<{ items: RazorpayPayment[] }>("GET", `/orders/${encodeURIComponent(providerOrderId)}/payments`);
    return list.items.map(fromRazorpayPayment);
  }

  async refund(input: { paymentId: string; amountPaise: number; operationId: string }) {
    const refund = await this.call<RazorpayRefund>("POST", `/payments/${encodeURIComponent(input.paymentId)}/refund`, {
      amount: input.amountPaise,
      receipt: input.operationId.slice(0, 40),
      notes: { operation_id: input.operationId },
    });
    return fromRazorpayRefund(refund);
  }

  async findRefund(paymentId: string, operationId: string) {
    const list = await this.call<{ items: RazorpayRefund[] }>("GET", `/payments/${encodeURIComponent(paymentId)}/refunds?count=100`);
    return list.items.map(fromRazorpayRefund).find((refund) => refund.operationId === operationId) ?? null;
  }

  verifyCheckoutSignature(input: { providerOrderId: string; paymentId: string; signature: string }) {
    return safeEqual(hmacHex(this.keySecret, `${input.providerOrderId}|${input.paymentId}`), input.signature);
  }

  verifyWebhook(rawBody: string, signature: string) {
    return safeEqual(hmacHex(this.webhookSecret, rawBody), signature);
  }
}

// ---------------------------------------------------------------- built-in test gateway

const TEST_SECRET = "test-gateway-secret-not-for-real-money";

type TestState = { orders: Map<string, { amountPaise: number; payments: GatewayPayment[] }>; refunds: GatewayRefund[]; failNextCreate: boolean };
const TEST_KEY = "__kfTestGateway";

function testState(): TestState {
  const g = globalThis as typeof globalThis & { [TEST_KEY]?: TestState };
  g[TEST_KEY] ??= { orders: new Map(), refunds: [], failNextCreate: false };
  return g[TEST_KEY];
}

/** Development/tests only. Payments are simulated with `simulateTestPayment`. */
export class TestGateway implements PaymentGateway {
  readonly name = "test" as const;
  readonly keyId = "rzp_test_builtin";

  async createOrder(input: { amountPaise: number }) {
    const state = testState();
    if (state.failNextCreate) {
      state.failNextCreate = false;
      throw new GatewayError("Test gateway is unavailable.");
    }
    const id = `order_test_${randomBytes(7).toString("hex")}`;
    state.orders.set(id, { amountPaise: input.amountPaise, payments: [] });
    return { id };
  }

  async fetchOrderPayments(providerOrderId: string) {
    return [...(testState().orders.get(providerOrderId)?.payments ?? [])];
  }

  async refund(input: { paymentId: string; amountPaise: number; operationId: string }) {
    const refund: GatewayRefund = { id: `rfnd_test_${randomBytes(7).toString("hex")}`, paymentId: input.paymentId, amountPaise: input.amountPaise, status: "processed", operationId: input.operationId };
    testState().refunds.push(refund);
    return refund;
  }

  async findRefund(paymentId: string, operationId: string) {
    return testState().refunds.find((refund) => refund.paymentId === paymentId && refund.operationId === operationId) ?? null;
  }

  verifyCheckoutSignature(input: { providerOrderId: string; paymentId: string; signature: string }) {
    return safeEqual(hmacHex(TEST_SECRET, `${input.providerOrderId}|${input.paymentId}`), input.signature);
  }

  verifyWebhook(rawBody: string, signature: string) {
    return safeEqual(hmacHex(TEST_SECRET, rawBody), signature);
  }
}

/** Make the test gateway record a payment attempt, as a customer paying would. */
export function simulateTestPayment(
  providerOrderId: string,
  outcome: "captured" | "authorized" | "failed",
  amountPaise?: number,
): { paymentId: string; signature: string } | null {
  const order = testState().orders.get(providerOrderId);
  if (!order) return null;
  const paymentId = `pay_test_${randomBytes(7).toString("hex")}`;
  order.payments.push({
    id: paymentId,
    orderId: providerOrderId,
    amountPaise: amountPaise ?? order.amountPaise,
    currency: "INR",
    status: outcome,
    errorDescription: outcome === "failed" ? "Test payment declined." : null,
  });
  return { paymentId, signature: hmacHex(TEST_SECRET, `${providerOrderId}|${paymentId}`) };
}

/** Change a simulated payment's status (e.g. authorized → captured). */
export function setTestPaymentStatus(providerOrderId: string, paymentId: string, status: GatewayPayment["status"]): void {
  const payment = testState().orders.get(providerOrderId)?.payments.find((row) => row.id === paymentId);
  if (payment) payment.status = status;
}

export function signTestWebhook(rawBody: string): string {
  return hmacHex(TEST_SECRET, rawBody);
}

export function failNextTestOrder(): void {
  testState().failNextCreate = true;
}

// ---------------------------------------------------------------- selection

let override: PaymentGateway | null | undefined;

/** Tests may swap the gateway. */
export function setGateway(next: PaymentGateway | null | undefined): void {
  override = next;
}

export function gateway(): PaymentGateway | null {
  if (override !== undefined) return override;
  const keys = env().razorpay;
  if (keys) return new RazorpayGateway(keys.keyId, keys.keySecret, keys.webhookSecret);
  const appEnv = env().appEnv;
  return appEnv === "development" || appEnv === "test" ? new TestGateway() : null;
}
