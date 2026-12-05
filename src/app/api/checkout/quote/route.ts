import { quoteCart, type Fixture } from "@/lib/commerce";
import { errorJson, readJson } from "@/lib/http";

const fixtures: Fixture[] = ["staging-day1", "race-pack", "catalogue"];

export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = body.value as { fixture?: Fixture; pin?: string; lines?: unknown };
  if (!value.fixture || !fixtures.includes(value.fixture) || typeof value.pin !== "string") {
    return errorJson(400, "invalid_fields", "Quote needs a fixture, a PIN, and lines.");
  }
  const quote = quoteCart({ fixture: value.fixture, pin: value.pin, lines: value.lines });
  if (!quote.ok) {
    return errorJson(quote.status, quote.code, quote.message, { blockers: quote.blockers });
  }
  return Response.json(quote);
}
