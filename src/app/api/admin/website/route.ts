import { requireStaff } from "@/lib/auth/request";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";
import { readContent, saveContent } from "@/lib/store/website";

/** The announcement bar, home-page banners and story line, as saved. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "website.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ content: await readContent(auth.db) }, { headers: { "cache-control": "no-store" } });
}

/** Replace the website content. Body: { announcement, banners, storyText } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "website.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  return catalogueResponse(await saveContent(auth.db, auth.staff, body.value));
}
