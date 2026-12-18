import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { supplierStatement } from "@/lib/store/purchasing";

/** Invoices, payments, debit notes and the running balance owed. */
export async function GET(request: Request, route: { params: Promise<{ code: string }> }) {
  const auth = await requireStaff(request, "purchases.manage");
  if (!auth.ok) return auth.response;
  const statement = await supplierStatement(auth.db, (await route.params).code);
  if (!statement) return catalogueResponse({ ok: false, status: 404, code: "not_found", message: "No supplier with that code." });
  return Response.json(statement, { headers: { "cache-control": "no-store" } });
}
