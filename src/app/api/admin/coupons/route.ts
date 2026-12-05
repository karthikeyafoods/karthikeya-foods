import { asc } from "drizzle-orm";
import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { coupons } from "@/lib/db/schema";
import { readJson } from "@/lib/http";
import { createCoupon } from "@/lib/store/admin";

export async function GET(request: Request) {
  const auth = await requireStaff(request, "offers.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ coupons: await auth.db.select().from(coupons).orderBy(asc(coupons.startsAt)) }, { headers: { "cache-control": "no-store" } });
}

/** Body: { code, kind: "percent" | "flat", value, skus?, minSubtotalPaise?, startsAt, endsAt, maxUses?, campaignId? } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "offers.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await createCoupon(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>), 201);
}
