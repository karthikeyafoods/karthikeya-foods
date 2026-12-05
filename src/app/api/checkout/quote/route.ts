import { catalogueResponse } from "@/lib/catalogue-http";
import { jsonBody, storeContext } from "@/lib/store/http";
import { buildQuote, publicQuote } from "@/lib/store/quote";

/** Price a basket on the server. Body: { lines: [{ sku, quantity }], pin, couponCode? } */
export async function POST(request: Request) {
  const context = await storeContext(request);
  if (!context.ok) return context.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const quote = await buildQuote(context.db, { lines: body.value.lines, pin: body.value.pin, couponCode: body.value.couponCode });
  return catalogueResponse(quote.ok ? publicQuote(quote) : quote);
}
