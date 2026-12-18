import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { dispatchTransfer } from "@/lib/store/stores";

/** Send an approved transfer: takes earliest-expiry released stock from the source. */
export async function POST(request: Request, route: { params: Promise<{ number: string }> }) {
  const auth = await requireStaff(request, "stock.transfer");
  if (!auth.ok) return auth.response;
  return catalogueResponse(await dispatchTransfer(auth.db, auth.staff, (await route.params).number));
}
