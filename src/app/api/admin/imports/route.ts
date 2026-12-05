import { importChannelOrders } from "@/lib/commerce";
import { errorJson, readJson } from "@/lib/http";
import { readStaffRole } from "@/lib/roles";

export async function POST(request: Request) {
  const role = readStaffRole(request);
  if (!role || role === "marketing") {
    return errorJson(401, "unauthorized", "Fulfilment, finance, or the owner can import channel sales.");
  }
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = body.value as { dryRun?: boolean; rows?: unknown };
  if (typeof value.dryRun !== "boolean") {
    return errorJson(400, "invalid_fields", "Set dryRun to true to preview, or false to commit.");
  }
  const result = importChannelOrders(value.rows, value.dryRun);
  if (!result.ok) return errorJson(result.status, result.code, result.message);
  return Response.json(result);
}
