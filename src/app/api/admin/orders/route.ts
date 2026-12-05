import { listOrdersForStaff } from "@/lib/commerce";
import { errorJson } from "@/lib/http";
import { readStaffRole } from "@/lib/roles";

export async function GET(request: Request) {
  const role = readStaffRole(request);
  if (!role) return errorJson(401, "unauthorized", "A staff role is required.");
  const result = listOrdersForStaff(role);
  if (!result.ok) return errorJson(result.status, result.code, result.message);
  return Response.json(result);
}
