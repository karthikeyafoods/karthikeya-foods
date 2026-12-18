import { requireStaff } from "@/lib/auth/request";
import { queueCounts, searchOrders } from "@/lib/store/staff-orders";

/** Search: ?q= (number, channel order id, customer, phone, email, PIN) &channel= &sku= &queue=to_pack|review|awaiting_payment|dispatched */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "orders.view");
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const scope = auth.staff.locationScope === "assigned" ? auth.staff.locationIds : null;
  const rows = await searchOrders(auth.db, { q: params.get("q"), channel: params.get("channel"), sku: params.get("sku"), queue: params.get("queue") }, 100, scope);
  return Response.json({ orders: rows, counts: await queueCounts(auth.db, scope) }, { headers: { "cache-control": "no-store" } });
}
