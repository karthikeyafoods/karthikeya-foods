import { catalogueResponse } from "@/lib/catalogue-http";
import { errorJson } from "@/lib/http";
import { saveAddress } from "@/lib/store/customers";
import { jsonBody, storeContext } from "@/lib/store/http";

/** Body: { label?, line1, line2?, city, state, pin, phone? } */
export async function POST(request: Request) {
  const context = await storeContext(request);
  if (!context.ok) return context.response;
  if (!context.customer) return errorJson(401, "signed_out", "Please sign in.");
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await saveAddress(context.db, context.customer, body.value), 201);
}
