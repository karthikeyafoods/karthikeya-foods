import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { createLocation, listLocations } from "@/lib/store/locations";

/** Locations the signed-in person may use. ?all=1 includes inactive ones. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "locations.view");
  if (!auth.ok) return auth.response;
  const includeInactive = new URL(request.url).searchParams.get("all") === "1";
  return Response.json({ locations: await listLocations(auth.db, auth.staff, { includeInactive }) }, { headers: { "cache-control": "no-store" } });
}

/** Body: { code, name, kind, address fields, phone?, email?, gstin?, invoicePrefix? } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "locations.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await createLocation(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>), 201);
}
