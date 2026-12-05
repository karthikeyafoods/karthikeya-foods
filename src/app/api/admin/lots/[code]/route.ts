import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { errorJson, readJson } from "@/lib/http";
import { lotDetail, setLotState } from "@/lib/store/inventory";

/** One lot with its movement ledger and the orders holding it. */
export async function GET(request: Request, route: { params: Promise<{ code: string }> }) {
  const auth = await requireStaff(request, "inventory.manage");
  if (!auth.ok) return auth.response;
  const detail = await lotDetail(auth.db, (await route.params).code);
  if (!detail) return errorJson(404, "not_found", "No lot with that code.");
  return Response.json(detail, { headers: { "cache-control": "no-store" } });
}

/** Release a lot for sale or hold it. Body: { state: "released" | "held", reason? } */
export async function POST(request: Request, route: { params: Promise<{ code: string }> }) {
  const auth = await requireStaff(request, "inventory.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = (body.value ?? {}) as { state?: unknown; reason?: unknown };
  if (value.state !== "released" && value.state !== "held") return errorJson(400, "invalid_fields", "State must be released or held.");
  const reason = typeof value.reason === "string" ? value.reason : null;
  return catalogueResponse(await setLotState(auth.db, auth.staff, (await route.params).code, value.state, reason));
}
