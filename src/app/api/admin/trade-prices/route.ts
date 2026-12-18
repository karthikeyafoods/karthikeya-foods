import { requireStaff } from "@/lib/auth/request";
import { tradePriceList } from "@/lib/store/trade";

/** Private trade price list: retailer and distributor rates per pack. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "wholesale.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ prices: await tradePriceList(auth.db) }, { headers: { "cache-control": "no-store" } });
}
