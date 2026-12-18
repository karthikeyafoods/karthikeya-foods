import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { listSuppliers, saveSupplier } from "@/lib/store/purchasing";

/** Suppliers with what is owed to each. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "purchases.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ suppliers: await listSuppliers(auth.db) }, { headers: { "cache-control": "no-store" } });
}

/** Body: { code, name, gstin?, phone?, email?, address?, paymentTermsDays? } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "purchases.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await saveSupplier(auth.db, auth.staff, input, { create: true }), 201);
}
