import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { completeBill } from "@/lib/store/pos";

/**
 * Complete a sale. Body: { clientKey, cart: [{ sku, quantity, discountPaise? }],
 * payments: [{ method, amountPaise, tenderedPaise?, status?, reference? }], heldBillId?, customerName?, customerPhone? }.
 * The same clientKey returns the same bill.
 */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "pos.bill");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const result = await completeBill(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>);
  return catalogueResponse(result, result.ok && !result.replayed ? 201 : 200);
}
