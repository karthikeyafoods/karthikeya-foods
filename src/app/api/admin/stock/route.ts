import { requireStaff } from "@/lib/auth/request";
import { stockOverview } from "@/lib/store/stores";

/** Stock by pack at main stock and each location the person may see. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "locations.view");
  if (!auth.ok) return auth.response;
  return Response.json(await stockOverview(auth.db, auth.staff), { headers: { "cache-control": "no-store" } });
}
