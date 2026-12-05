import { requireStaff } from "@/lib/auth/request";
import { openInvoices } from "@/lib/store/finance";

/** Trade invoices with money still owed. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ invoices: await openInvoices(auth.db) }, { headers: { "cache-control": "no-store" } });
}
