import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { tradeStatement } from "@/lib/store/trade";

/** Invoices, payments, running balance and overdue invoices. */
export async function GET(request: Request, route: { params: Promise<{ code: string }> }) {
  const auth = await requireStaff(request, "wholesale.manage");
  if (!auth.ok) return auth.response;
  const statement = await tradeStatement(auth.db, (await route.params).code);
  if (!statement) return catalogueResponse({ ok: false, status: 404, code: "not_found", message: "No account with that code." });
  return Response.json(statement, { headers: { "cache-control": "no-store" } });
}
