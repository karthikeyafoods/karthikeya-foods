import { requireStaff } from "@/lib/auth/request";
import { listCustomers } from "@/lib/store/oversight";

/** Customers with paid orders and spend. Query: q (name, email or mobile), page */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "customers.view");
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  return Response.json(await listCustomers(auth.db, { q: params.get("q"), page: Number(params.get("page") ?? 1) || 1 }, auth.staff.locationScope === "assigned" ? auth.staff.locationIds : null), { headers: { "cache-control": "no-store" } });
}
