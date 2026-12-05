import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { recentLedger, reverseEvent } from "@/lib/store/finance";

/** The latest ledger entries, newest first. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  const rows = await recentLedger(auth.db, 200);
  return Response.json(
    { entries: rows.map(({ event, order, by }) => ({ ...event, createdAt: event.createdAt.toISOString(), order, by })) },
    { headers: { "cache-control": "no-store" } },
  );
}

/** Correct a manual entry with a reversal. Body: { reference, reason } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await reverseEvent(auth.db, auth.staff, (body.value ?? {}) as Record<string, unknown>));
}

