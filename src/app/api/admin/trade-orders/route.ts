import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { createTradeOrder } from "@/lib/store/trade";

/** Body: { accountCode, clientReference, lines: [{ sku, quantity }], note? }. Same reference returns the same invoice. */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "wholesale.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await createTradeOrder(auth.db, auth.staff, input), 201);
}
