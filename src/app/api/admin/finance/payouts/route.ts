import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { listPayouts, recordPayout, unsettled } from "@/lib/store/finance";

/** Payouts, and captures/refunds the gateway has not paid out yet. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ payouts: await listPayouts(auth.db), unsettled: await unsettled(auth.db) }, { headers: { "cache-control": "no-store" } });
}

/** Body: { reference, effectiveDate, amountPaise, lines: [{ type: "capture" | "refund" | "fee", providerId, amountPaise }] } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const result = await recordPayout(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>);
  return catalogueResponse(result, result.ok && !result.replayed ? 201 : 200);
}

