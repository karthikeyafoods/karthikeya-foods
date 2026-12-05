import type { Failure } from "./catalogue-store";
import { errorJson } from "./http";

/** Turn a catalogue service result into a JSON response. */
export function catalogueResponse<T extends { ok: true }>(result: T | Failure, status = 200): Response {
  if (!result.ok) {
    return errorJson(result.status, result.code, result.message, result.details === undefined ? undefined : { details: result.details });
  }
  return Response.json(result, { status, headers: { "cache-control": "no-store" } });
}
