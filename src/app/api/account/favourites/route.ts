import { catalogueResponse } from "@/lib/catalogue-http";
import { errorJson } from "@/lib/http";
import { setFavourite } from "@/lib/store/customers";
import { jsonBody, storeContext } from "@/lib/store/http";

async function change(request: Request, on: boolean) {
  const context = await storeContext(request);
  if (!context.ok) return context.response;
  if (!context.customer) return errorJson(401, "signed_out", "Please sign in.");
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await setFavourite(context.db, context.customer, body.value.slug, on));
}

/** Body: { slug } */
export const POST = (request: Request) => change(request, true);
export const DELETE = (request: Request) => change(request, false);
