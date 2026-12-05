import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/request";
import { postRefund } from "@/lib/commerce";
import { errorJson, readJson } from "@/lib/http";

export async function POST(request: Request) {
  const auth = await requireStaff(request, "refunds.approve");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = body.value as {
    orderId?: string;
    operationId?: string;
    merchandisePaise?: number;
    taxPaise?: number;
    reason?: string;
  };
  if (!value.orderId || !value.operationId || typeof value.merchandisePaise !== "number" || typeof value.taxPaise !== "number" || typeof value.reason !== "string") {
    return errorJson(400, "invalid_fields", "Refund needs an order, operation id, amounts, and a reason.");
  }
  const result = postRefund({
    orderId: value.orderId,
    operationId: value.operationId,
    merchandisePaise: value.merchandisePaise,
    taxPaise: value.taxPaise,
    reason: value.reason,
  });
  if (!result.ok) return errorJson(result.status, result.code, result.message);
  if (!result.replayed) {
    await audit(auth.db, {
      actor: auth.staff,
      action: "refund.approved",
      entityType: "order",
      entityId: value.orderId,
      reason: value.reason,
      after: result.refund,
    });
  }
  return Response.json({ ok: true, replayed: result.replayed, refund: result.refund }, { status: result.status });
}
