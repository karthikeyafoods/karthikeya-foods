import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { daySettlement } from "@/lib/store/pos";

import { eq } from "drizzle-orm";
import { locations } from "@/lib/db/schema";
import { errorJson } from "@/lib/http";
import { istDate } from "@/lib/store/common";

/** ?location=CODE&day=YYYY-MM-DD (default today). The store's day: takings by method, returns, shift counts. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "pos.manage");
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const code = (params.get("location") ?? "").trim().toUpperCase();
  const [place] = code ? await auth.db.select({ id: locations.id }).from(locations).where(eq(locations.code, code)).limit(1) : [];
  if (!place) return errorJson(404, "not_found", "No location with that code.");
  return catalogueResponse(await daySettlement(auth.db, auth.staff, place.id, params.get("day") || istDate()));
}
