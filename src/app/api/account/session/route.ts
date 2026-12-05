import { catalogueResponse } from "@/lib/catalogue-http";
import { customerCookie, readCustomerToken, signOutCustomer, verifySignInCode } from "@/lib/store/customers";
import { jsonBody, noStore, storeContext } from "@/lib/store/http";

/** Body: { challengeId, code }. Signs in and sets the session cookie. */
export async function POST(request: Request) {
  const context = await storeContext(request);
  if (!context.ok) return context.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const result = await verifySignInCode(context.db, body.value);
  if (!result.ok) return catalogueResponse(result);
  return Response.json({ ok: true, email: result.customer.email }, { headers: { ...noStore, "set-cookie": customerCookie(result.token) } });
}

export async function DELETE(request: Request) {
  const context = await storeContext(request);
  if (!context.ok) return context.response;
  await signOutCustomer(context.db, readCustomerToken(request.headers.get("cookie")));
  return Response.json({ ok: true }, { headers: { ...noStore, "set-cookie": customerCookie(null) } });
}
