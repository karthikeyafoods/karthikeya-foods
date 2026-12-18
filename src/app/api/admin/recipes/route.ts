import { requireStaff } from "@/lib/auth/request";
import { listRecipes } from "@/lib/store/production";

/** Recipes. Lines and method only with production.recipes. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "production.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ recipes: await listRecipes(auth.db, auth.staff) }, { headers: { "cache-control": "no-store" } });
}
