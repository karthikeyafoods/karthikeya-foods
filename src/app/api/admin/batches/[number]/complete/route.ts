import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { completeBatch } from "@/lib/store/production";

/** Body: { packsMade, lotCode, bestBefore, packedOn?, labourPaise?, overheadPaise? }. The finished lot waits for quality. */
export async function POST(request: Request, route: { params: Promise<{ number: string }> }) {
  const auth = await requireStaff(request, "production.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const input = (body.value ?? {}) as Record<string, unknown>;
  return catalogueResponse(await completeBatch(auth.db, auth.staff, (await route.params).number, input));
}
