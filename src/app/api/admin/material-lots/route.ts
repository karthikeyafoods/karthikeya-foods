import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { receiveMaterialLot } from "@/lib/store/production";

/** Record material without a goods receipt (opening count). Body: { materialCode, lotCode, quantity, costPaise?, receivedOn?, bestBefore?, reason } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "production.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await receiveMaterialLot(auth.db, auth.staff, input), 201);
}
