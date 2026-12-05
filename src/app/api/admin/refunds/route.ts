import { postRefund } from "@/lib/commerce";
import { errorJson, readJson } from "@/lib/http";
import { readStaffRole } from "@/lib/roles";

export async function POST(request: Request) {
  const role = readStaffRole(request);
  if (!role) return errorJson(401, "unauthorized", "A staff role is required.");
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
    role,
    orderId: value.orderId,
    operationId: value.operationId,
    merchandisePaise: value.merchandisePaise,
    taxPaise: value.taxPaise,
    reason: value.reason,
  });
  if (!result.ok) return errorJson(result.status, result.code, result.message);
  return Response.json({ ok: true, replayed: result.replayed, refund: result.refund }, { status: result.status });
}
