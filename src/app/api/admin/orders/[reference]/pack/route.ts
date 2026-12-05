import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { startPacking } from "@/lib/store/fulfilment";

/** Mark an order as being packed. */
export async function POST(request: Request, route: { params: Promise<{ reference: string }> }) {
  const auth = await requireStaff(request, "fulfilment.dispatch");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await startPacking(auth.db, auth.staff, (await route.params).reference));
}
