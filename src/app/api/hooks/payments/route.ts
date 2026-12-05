import { verifyPayment } from "@/lib/commerce";
import { errorJson, readJson } from "@/lib/http";

export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = body.value as {
    orderId?: string;
    amountPaise?: number;
    currency?: string;
    eventId?: string;
    signature?: string;
  };
  if (!value.orderId || !value.currency || !value.eventId || !value.signature || typeof value.amountPaise !== "number") {
    return errorJson(400, "invalid_fields", "Payment events need an order, amount, currency, event id, and signature.");
  }
  const result = verifyPayment({
    orderId: value.orderId,
    amountPaise: value.amountPaise,
    currency: value.currency,
    eventId: value.eventId,
    signature: value.signature,
  });
  if (!result.ok) return errorJson(result.status, result.code, result.message);
  return Response.json({ ok: true, replayed: result.replayed, order: result.order }, { status: result.status });
}
