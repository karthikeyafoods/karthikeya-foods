import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { asc, eq } from "drizzle-orm";
import { materials } from "@/lib/db/schema";
import { createPurchaseOrder, listPurchaseOrders } from "@/lib/store/purchasing";

/** Purchase orders with lines, plus the materials that can be ordered. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "purchases.manage");
  if (!auth.ok) return auth.response;
  const [orders, materialList] = await Promise.all([listPurchaseOrders(auth.db), auth.db.select({ code: materials.code, name: materials.name, unit: materials.unit, kind: materials.kind }).from(materials).where(eq(materials.active, true)).orderBy(asc(materials.name))]);
  return Response.json({ orders, materials: materialList }, { headers: { "cache-control": "no-store" } });
}

/** Body: { supplierCode, expectedOn?, note?, lines: [{ materialCode, quantity, linePaise, gstBp? }] } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "purchases.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await createPurchaseOrder(auth.db, auth.staff, input), 201);
}
