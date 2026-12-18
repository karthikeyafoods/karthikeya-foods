import { requireStaff } from "@/lib/auth/request";
import { searchAudit } from "@/lib/store/oversight";

/** Search the audit log. Query: q, action, entity, actor, location, from, to (IST days), page */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "audit.view");
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const result = await searchAudit(auth.db, {
    q: params.get("q"),
    action: params.get("action"),
    entityType: params.get("entity"),
    actor: params.get("actor"),
    location: params.get("location"),
    from: params.get("from"),
    to: params.get("to"),
    page: Number(params.get("page") ?? 1) || 1,
  });
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}
