import { catalogueResponse } from "@/lib/catalogue-http";
import { verifyTrackingCode } from "@/lib/store/customers";
import { jsonBody, storeContext } from "@/lib/store/http";

/** Body: { challengeId, code }. Returns the order number and a 24-hour order token. */
export async function POST(request: Request) {
  const context = await storeContext(request);
  if (!context.ok) return context.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await verifyTrackingCode(context.db, body.value));
}
