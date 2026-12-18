import { requireStaff } from "@/lib/auth/request";
import { errorJson } from "@/lib/http";
import { staffOrderDetail } from "@/lib/store/staff-orders";

/** One order with lines, lots, refunds, packing plan and timeline. */
export async function GET(request: Request, route: { params: Promise<{ reference: string }> }) {
  const auth = await requireStaff(request, "orders.view");
  if (!auth.ok) return auth.response;
  const detail = await staffOrderDetail(auth.db, (await route.params).reference, new Date(), auth.staff.locationScope === "assigned" ? auth.staff.locationIds : null);
  if (!detail) return errorJson(404, "not_found", "No order with that number.");
  return Response.json(detail, { headers: { "cache-control": "no-store" } });
}
