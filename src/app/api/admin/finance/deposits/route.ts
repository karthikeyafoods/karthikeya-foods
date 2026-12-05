import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { listDeposits, recordBankReceipt } from "@/lib/store/finance";

export async function GET(request: Request) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ deposits: await listDeposits(auth.db) }, { headers: { "cache-control": "no-store" } });
}

/** A bank deposit from the statement. Body: { reference (UTR), effectiveDate, amountPaise, memo? } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const result = await recordBankReceipt(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>);
  return catalogueResponse(result, result.ok && !result.replayed ? 201 : 200);
}

