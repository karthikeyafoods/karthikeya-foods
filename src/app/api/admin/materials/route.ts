import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { listMaterials, saveMaterial } from "@/lib/store/production";

/** Raw and packaging materials with usable and pending-QC stock. Lot costs only with costs.view. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "production.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ materials: await listMaterials(auth.db, auth.staff) }, { headers: { "cache-control": "no-store" } });
}

/** Body: { code, name, kind: raw | packaging, unit: g | ml | pcs, minStock? } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "production.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await saveMaterial(auth.db, auth.staff, input, { create: true }), 201);
}
