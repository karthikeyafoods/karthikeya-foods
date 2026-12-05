import { requireStaff } from "@/lib/auth/request";
import { IMPORT_TEMPLATE } from "@/lib/store/imports";

/** CSV template for channel sales, with two example rows (TEST values). */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "orders.import");
  if (!auth.ok) return auth.response;
  return new Response(IMPORT_TEMPLATE, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="karthikeya-sales-import-template.csv"' },
  });
}
