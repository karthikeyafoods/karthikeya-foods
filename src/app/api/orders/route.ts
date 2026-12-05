import { placeOrder, type Fixture } from "@/lib/commerce";
import { errorJson, readJson } from "@/lib/http";

const fixtures: Fixture[] = ["staging-day1", "race-pack", "catalogue"];

export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = body.value as {
    fixture?: Fixture;
    pin?: string;
    challenge?: string;
    lines?: unknown;
    quoteVersion?: string;
  };
  if (!value.fixture || !fixtures.includes(value.fixture) || typeof value.pin !== "string" || typeof value.quoteVersion !== "string" || typeof value.challenge !== "string") {
    return errorJson(400, "invalid_fields", "Order needs a fixture, PIN, contact challenge, lines, and quote version.");
  }
  const result = placeOrder({
    idempotencyKey: request.headers.get("Idempotency-Key") ?? "",
    fixture: value.fixture,
    pin: value.pin,
    challenge: value.challenge,
    lines: value.lines,
    quoteVersion: value.quoteVersion,
  });
  if (!result.ok) {
    return errorJson(result.status, result.code, result.message, {
      blockers: result.blockers,
      quote: "quote" in result ? result.quote : undefined,
    });
  }
  return Response.json({ ok: true, replayed: result.replayed, order: result.order }, { status: result.status });
}
