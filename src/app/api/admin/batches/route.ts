import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { listBatches, planBatch } from "@/lib/store/production";

/** Production batches. Materials issued only with production.recipes; costs only with costs.view. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "production.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ batches: await listBatches(auth.db, auth.staff) }, { headers: { "cache-control": "no-store" } });
}

/** Plan a batch from the approved recipe. Body: { sku, plannedPacks } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "production.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await planBatch(auth.db, auth.staff, input), 201);
}
