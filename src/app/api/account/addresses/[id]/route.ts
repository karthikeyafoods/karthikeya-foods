import { errorJson } from "@/lib/http";
import { deleteAddress } from "@/lib/store/customers";
import { storeContext } from "@/lib/store/http";

export async function DELETE(request: Request, route: { params: Promise<{ id: string }> }) {
  const context = await storeContext(request);
  if (!context.ok) return context.response;
  if (!context.customer) return errorJson(401, "signed_out", "Please sign in.");
  await deleteAddress(context.db, context.customer, (await route.params).id);
  return Response.json({ ok: true });
}
