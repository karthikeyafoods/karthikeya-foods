import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { listCosts, setUnitCost } from "@/lib/store/finance";

/** Unit cost history per pack (private: owner and finance). */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ costs: await listCosts(auth.db) }, { headers: { "cache-control": "no-store" } });
}

/** Body: { sku, unitCostPaise, effectiveFrom: "YYYY-MM-DD" } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await setUnitCost(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>), 201);
}

