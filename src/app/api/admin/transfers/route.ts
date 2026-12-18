import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { listTransfers, requestTransfer } from "@/lib/store/stores";

/** Transfers touching the person's locations (all, for all-location staff), newest first. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "stock.transfer");
  if (!auth.ok) return auth.response;
  return Response.json({ transfers: await listTransfers(auth.db, auth.staff) }, { headers: { "cache-control": "no-store" } });
}

/** Body: { from: code | "MAIN", to: code | "MAIN", lines: [{ sku, quantity }], note? } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "stock.transfer");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await requestTransfer(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>), 201);
}
