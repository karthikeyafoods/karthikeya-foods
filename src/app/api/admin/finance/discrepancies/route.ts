import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { and, inArray, isNull } from "drizzle-orm";
import { staffUsers } from "@/lib/db/schema";
import { listDiscrepancies, openDiscrepancy } from "@/lib/store/finance";

export async function GET(request: Request) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  // Who can be assigned: active owners, admins and finance staff.
  const people = await auth.db
    .select({ id: staffUsers.id, name: staffUsers.name })
    .from(staffUsers)
    .where(and(inArray(staffUsers.roleKey, ["super_admin", "admin", "accountant"]), isNull(staffUsers.disabledAt)));
  return Response.json({ discrepancies: await listDiscrepancies(auth.db), people }, { headers: { "cache-control": "no-store" } });
}

/** Body: { subject, differencePaise, description, assignedTo? } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await openDiscrepancy(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>), 201);
}

