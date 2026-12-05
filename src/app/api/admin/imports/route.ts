import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/request";
import { importChannelOrders } from "@/lib/commerce";
import { errorJson, readJson } from "@/lib/http";

export async function POST(request: Request) {
  const auth = await requireStaff(request, "orders.import");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = body.value as { dryRun?: boolean; rows?: unknown };
  if (typeof value.dryRun !== "boolean") {
    return errorJson(400, "invalid_fields", "Set dryRun to true to preview, or false to commit.");
  }
  const result = importChannelOrders(value.rows, value.dryRun);
  if (!result.ok) return errorJson(result.status, result.code, result.message);
  if (!value.dryRun) {
    await audit(auth.db, {
      actor: auth.staff,
      action: "orders.imported",
      entityType: "import",
      after: { committed: result.committed, rejected: result.results.filter((row) => !row.ok).length },
    });
  }
  return Response.json(result);
}
