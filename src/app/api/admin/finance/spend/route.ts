import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { errorJson, readJson } from "@/lib/http";
import { can } from "@/lib/roles";
import { recordSpend } from "@/lib/store/finance";

/** Dated marketing spend by campaign (marketing, finance, owner) or another expense (finance, owner). Body: { kind?, campaignId?, effectiveDate, amountPaise, reference?, memo? } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "marketing.spend");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = (body.value ?? {}) as Record<string, unknown>;
  if (value.kind === "expense" && !can(auth.staff.role, "finance.manage")) return errorJson(403, "forbidden", "Only finance and the owner record expenses.");
  return catalogueResponse(await recordSpend(auth.db, auth.staff, value), 201);
}
