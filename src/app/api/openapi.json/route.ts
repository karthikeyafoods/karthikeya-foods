import { openApiDocument } from "@/lib/api-spec";
import { requireStaff } from "@/lib/auth/request";

/** The API specification as OpenAPI 3.1, for signed-in staff. Also in docs/openapi.json. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "catalogue.view");
  if (!auth.ok) return auth.response;
  return Response.json(openApiDocument(), { headers: { "cache-control": "no-store" } });
}
