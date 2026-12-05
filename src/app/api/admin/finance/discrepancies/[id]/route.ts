import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { updateDiscrepancy } from "@/lib/store/finance";

/** Body: { assignedTo? (staff id or null), resolution? } */
export async function POST(request: Request, route: { params: Promise<{ id: string }> }) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await updateDiscrepancy(auth.db, auth.staff, (await route.params).id, (body.value ?? {}) as Record<string, unknown>));
}

