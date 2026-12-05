import { catalogueResponse } from "@/lib/catalogue-http";
import { requestSignInCode } from "@/lib/store/customers";
import { jsonBody, storeContext } from "@/lib/store/http";

/** Body: { email }. Sends a 6-digit sign-in code. */
export async function POST(request: Request) {
  const context = await storeContext(request);
  if (!context.ok) return context.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await requestSignInCode(context.db, body.value.email));
}
