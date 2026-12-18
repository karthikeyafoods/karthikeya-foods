import { requireStaff } from "@/lib/auth/request";
import { errorJson } from "@/lib/http";
import { listExpenses } from "@/lib/store/finance";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Expenses in a period with totals by category and store. Query: from, to (YYYY-MM-DD), category?, location? */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "finance.manage");
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const from = params.get("from") ?? `${today.slice(0, 8)}01`;
  const to = params.get("to") ?? today;
  if (!DATE.test(from) || !DATE.test(to) || from > to) return errorJson(400, "invalid_fields", "Dates are YYYY-MM-DD and from must not be after to.");
  const scope = { all: auth.staff.locationScope === "all", locationIds: auth.staff.locationIds };
  const result = await listExpenses(auth.db, { from, to, category: params.get("category"), locationCode: params.get("location") }, scope);
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}
