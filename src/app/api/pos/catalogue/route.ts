import { requireStaff } from "@/lib/auth/request";
import { counterCatalogue, myShift } from "@/lib/store/pos";

import { errorJson } from "@/lib/http";

/** ?q= name, SKU or barcode. Packs this store sells, with its sellable stock. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "pos.bill");
  if (!auth.ok) return auth.response;
  const shift = await myShift(auth.db, auth.staff);
  if (!shift) return errorJson(409, "no_shift", "Open a shift first.");
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return Response.json({ items: await counterCatalogue(auth.db, shift.location.id, q.slice(0, 80)) }, { headers: { "cache-control": "no-store" } });
}
