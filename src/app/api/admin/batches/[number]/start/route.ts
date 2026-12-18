import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { startBatch } from "@/lib/store/production";

/** Issue materials from released, in-date lots (earliest expiry first). All or nothing. */
export async function POST(request: Request, route: { params: Promise<{ number: string }> }) {
  const auth = await requireStaff(request, "production.manage");
  if (!auth.ok) return auth.response;
  return catalogueResponse(await startBatch(auth.db, auth.staff, (await route.params).number));
}
