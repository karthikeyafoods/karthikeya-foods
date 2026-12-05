import { errorJson } from "@/lib/http";
import { env } from "@/lib/env";
import { gateway, simulateTestPayment } from "@/lib/store/gateway";
import { jsonBody, noStore, orderAccess } from "@/lib/store/http";

/**
 * Development only: stands in for the Razorpay window when no keys are set.
 * Body: { outcome: "captured" | "failed" }. Returns what Checkout.js would.
 */
export async function POST(request: Request, context: { params: Promise<{ reference: string }> }) {
  if (env().appEnv !== "development" || gateway()?.name !== "test") return errorJson(404, "not_found", "Not found.");
  const access = await orderAccess(request, (await context.params).reference);
  if (!access.ok) return access.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const outcome = body.value.outcome === "failed" ? "failed" : "captured";
  if (!access.order.providerOrderId) return errorJson(409, "not_started", "Start the payment first.");
  const simulated = simulateTestPayment(access.order.providerOrderId, outcome);
  if (!simulated) return errorJson(409, "unknown_order", "The test gateway does not know this order (the server restarted). Retry the payment.");
  return Response.json(
    outcome === "captured"
      ? { ok: true, providerOrderId: access.order.providerOrderId, paymentId: simulated.paymentId, signature: simulated.signature }
      : { ok: false, message: "Test payment declined." },
    { headers: noStore },
  );
}
