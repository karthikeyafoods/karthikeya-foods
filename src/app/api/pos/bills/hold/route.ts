import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { holdBill } from "@/lib/store/pos";

/** Body: { cart, label? }. Keeps the cart; takes no stock. */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "pos.bill");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await holdBill(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>), 201);
}
