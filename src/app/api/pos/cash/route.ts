import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { moveCash } from "@/lib/store/pos";

/** Body: { kind: "pay_in" | "pay_out", amountPaise, reason } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "pos.bill");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await moveCash(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>));
}
