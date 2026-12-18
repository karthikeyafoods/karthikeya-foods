import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { closeShift } from "@/lib/store/pos";

/** Body: { countedCashPaise, note?, shiftId? } (another person's shift needs pos.manage). A note is required when the count differs. */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "pos.bill");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await closeShift(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>));
}
