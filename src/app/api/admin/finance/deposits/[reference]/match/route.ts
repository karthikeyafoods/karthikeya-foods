import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { matchDeposit, unmatchDeposit } from "@/lib/store/finance";

/** Match to a payout. Body: { payoutReference }. A different amount opens a discrepancy instead. */
export async function POST(request: Request, route: { params: Promise<{ reference: string }> }) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const bankReference = decodeURIComponent((await route.params).reference);
  return catalogueResponse(await matchDeposit(auth.db, auth.staff, { bankReference, payoutReference: (body.value as { payoutReference?: unknown })?.payoutReference }));
}

/** Undo a wrong match. Body: { reason } */
export async function DELETE(request: Request, route: { params: Promise<{ reference: string }> }) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await unmatchDeposit(auth.db, auth.staff, decodeURIComponent((await route.params).reference), (body.value as { reason?: unknown })?.reason));
}

