import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { voidHeldBill } from "@/lib/store/pos";

/** Body: { reason }. Only a held bill. */
export async function POST(request: Request, route: { params: Promise<{ id: string }> }) {
  const auth = await requireStaff(request, "pos.bill");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const id = (await route.params).id;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return catalogueResponse({ ok: false, status: 404, code: "not_found", message: "No held bill with that id." });
  return catalogueResponse(await voidHeldBill(auth.db, auth.staff, id, ((body.value ?? {}) as Record<string, unknown>).reason));
}
