import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { listPins, savePins } from "@/lib/store/delivery";

export async function GET(request: Request) {
  const auth = await requireStaff(request, "orders.view");
  if (!auth.ok) return auth.response;
  return Response.json({ pins: await listPins(auth.db) }, { headers: { "cache-control": "no-store" } });
}

/** Owner adds or changes serviceable PINs. Body: { rows: [{ pin, feePaise, etaDays?, active? }] } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "delivery.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await savePins(auth.db, auth.staff, (body.value as { rows?: unknown })?.rows));
}
