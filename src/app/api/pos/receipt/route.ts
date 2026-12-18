import { requireStaff } from "@/lib/auth/request";
import { receipt } from "@/lib/store/pos";

import { errorJson } from "@/lib/http";

/** ?invoice=TSA/2026-27/00001. Receipt details for a bill at your store. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "pos.bill");
  if (!auth.ok) return auth.response;
  const invoice = new URL(request.url).searchParams.get("invoice") ?? "";
  const found = invoice ? await receipt(auth.db, auth.staff, invoice.slice(0, 60)) : null;
  if (!found) return errorJson(404, "not_found", "No bill with that invoice number at your store.");
  return Response.json({ receipt: found }, { headers: { "cache-control": "no-store" } });
}
