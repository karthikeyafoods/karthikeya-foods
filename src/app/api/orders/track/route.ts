import { catalogueResponse } from "@/lib/catalogue-http";
import { requestTrackingCode } from "@/lib/store/customers";
import { jsonBody, storeContext } from "@/lib/store/http";

/** Body: { reference, contact } (email or mobile used at checkout). The reply never says whether they matched. */
export async function POST(request: Request) {
  const context = await storeContext(request);
  if (!context.ok) return context.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await requestTrackingCode(context.db, body.value));
}
