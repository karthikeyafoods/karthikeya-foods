import { requireStaff } from "@/lib/auth/request";
import { errorJson } from "@/lib/http";
import { payoutDetail } from "@/lib/store/finance";

/** Deposit → payout → captures, refunds and fees → orders. */
export async function GET(request: Request, route: { params: Promise<{ reference: string }> }) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  const detail = await payoutDetail(auth.db, decodeURIComponent((await route.params).reference));
  if (!detail) return errorJson(404, "not_found", "No payout with that reference.");
  return Response.json(detail, { headers: { "cache-control": "no-store" } });
}
