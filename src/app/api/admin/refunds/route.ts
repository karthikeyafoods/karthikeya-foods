import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { createRefund } from "@/lib/store/refunds";

/**
 * Owner refunds an online payment.
 * Body: { reference, operationId, merchandisePaise, taxPaise, shippingPaise?, reason }
 */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "refunds.approve");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const result = await createRefund(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>);
  return catalogueResponse(result, result.ok ? result.status : 200);
}
