import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { recordReturn } from "@/lib/store/fulfilment";

/** Reviewed return. Body: { items: [{ lotCode, quantity, decision: "restock" | "discard" }], note } */
export async function POST(request: Request, route: { params: Promise<{ reference: string }> }) {
  const auth = await requireStaff(request, "fulfilment.dispatch");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await recordReturn(auth.db, auth.staff, (await route.params).reference, (body.value ?? {}) as Record<string, unknown>));
}
