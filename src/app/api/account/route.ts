import { errorJson } from "@/lib/http";
import { accountView } from "@/lib/store/customers";
import { noStore, storeContext } from "@/lib/store/http";

export async function GET(request: Request) {
  const context = await storeContext(request);
  if (!context.ok) return context.response;
  if (!context.customer) return errorJson(401, "signed_out", "Please sign in.");
  return Response.json({ ok: true, account: await accountView(context.db, context.customer) }, { headers: noStore });
}
