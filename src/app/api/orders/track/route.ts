import { trackOrder } from "@/lib/commerce";
import { errorJson, readJson } from "@/lib/http";

export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = body.value as { reference?: string; challenge?: string };
  if (typeof value.reference !== "string" || typeof value.challenge !== "string") {
    return errorJson(400, "invalid_fields", "Enter the order number and the 4-digit contact check.");
  }
  const result = trackOrder(value.reference.trim(), value.challenge.trim());
  if (!result.ok) return errorJson(result.status, result.code, result.message);
  return Response.json(result);
}
