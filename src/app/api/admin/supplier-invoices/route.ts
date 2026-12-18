import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { recordSupplierInvoice } from "@/lib/store/purchasing";

/** Body: { supplierCode, invoiceNumber, invoiceDate, dueDate?, taxablePaise, taxPaise, goodsReceiptNumber?, note? } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "purchases.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await recordSupplierInvoice(auth.db, auth.staff, input), 201);
}
