import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { importOrders } from "@/lib/store/imports";

/**
 * Import phone, WhatsApp, retail and wholesale sales.
 * Body: { dryRun: boolean, rows: [...] } or { dryRun, csv: "<text>" }. Template: GET /api/admin/imports/template
 */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "orders.import");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await importOrders(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>));
}
