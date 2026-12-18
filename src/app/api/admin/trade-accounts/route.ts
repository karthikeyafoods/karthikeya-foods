import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { listTradeAccounts, saveTradeAccount } from "@/lib/store/trade";

/** Retailers and distributors with what each owes. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "wholesale.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ accounts: await listTradeAccounts(auth.db) }, { headers: { "cache-control": "no-store" } });
}

/** Body: { code, name, kind: retailer | distributor, gstin?, phone?, email?, address?, creditLimitPaise?, paymentTermsDays? } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "wholesale.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await saveTradeAccount(auth.db, auth.staff, input, { create: true }), 201);
}
