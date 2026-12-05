import { requireStaff } from "@/lib/auth/request";
import { staffCatalogue } from "@/lib/catalogue-store";
import { can } from "@/lib/roles";

/** Every product with live and draft state. Trade rates only for owner and finance. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "catalogue.view");
  if (!auth.ok) return auth.response;
  const products = await staffCatalogue(auth.db, can(auth.staff.role, "catalogue.view_private_prices"));
  return Response.json({ products }, { headers: { "cache-control": "no-store" } });
}
