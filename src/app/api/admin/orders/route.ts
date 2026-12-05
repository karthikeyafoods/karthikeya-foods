import { requireStaff } from "@/lib/auth/request";
import { listOrdersForStaff } from "@/lib/commerce";

export async function GET(request: Request) {
  const auth = await requireStaff(request, "orders.view");
  if (!auth.ok) return auth.response;
  return Response.json({ orders: listOrdersForStaff() });
}
