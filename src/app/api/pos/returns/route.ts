import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { returnGoods } from "@/lib/store/pos";

/** Body: { invoiceNumber, lines: [{ sku, quantity, restock }], refundMethod, reason } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "pos.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  if (typeof input.invoiceNumber !== "string") return catalogueResponse({ ok: false, status: 400, code: "invalid_fields", message: "Give the invoice number." });
  return catalogueResponse(await returnGoods(auth.db, auth.staff, input.invoiceNumber, input), 201);
}
