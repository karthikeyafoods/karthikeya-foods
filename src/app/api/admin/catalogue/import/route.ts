import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { importCatalogue } from "@/lib/catalogue-store";
import { errorJson, readJson } from "@/lib/http";

/** Create draft packs from rows. dryRun: true previews; any rejected row stops the whole commit. */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "catalogue.import");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const value = body.value as { dryRun?: unknown; rows?: unknown };
  if (typeof value.dryRun !== "boolean") {
    return errorJson(400, "invalid_fields", "Set dryRun to true to preview, or false to commit.");
  }
  return catalogueResponse(await importCatalogue(auth.db, auth.staff, value.rows, { dryRun: value.dryRun }));
}
