import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { saveTradeAccount } from "@/lib/store/trade";

/** Edit an account, its credit limit or terms, or { active: false }. */
export async function POST(request: Request, route: { params: Promise<{ code: string }> }) {
  const auth = await requireStaff(request, "wholesale.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await saveTradeAccount(auth.db, auth.staff, { ...input, code: (await route.params).code }, { create: false }));
}
