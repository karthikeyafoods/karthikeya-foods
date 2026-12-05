import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { recordCollection } from "@/lib/store/finance";

/** Money received against a credit invoice. Body: { amountPaise, effectiveDate, receiptReference, memo? } */
export async function POST(request: Request, route: { params: Promise<{ reference: string }> }) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await recordCollection(auth.db, auth.staff, (await route.params).reference, (body.value ?? {}) as Record<string, unknown>));
}

