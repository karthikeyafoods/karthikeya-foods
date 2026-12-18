import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { decideTransfer } from "@/lib/store/stores";

/** Body: { approve: boolean, reason? } (a reason is required to reject). */
export async function POST(request: Request, route: { params: Promise<{ number: string }> }) {
  const auth = await requireStaff(request, "stock.transfer_approve");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await decideTransfer(auth.db, auth.staff, (await route.params).number, input));
}
