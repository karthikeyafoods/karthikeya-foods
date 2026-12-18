import { requireStaff } from "@/lib/auth/request";
import { getSetting, saveSetting, SETTINGS, type SettingKey } from "@/lib/catalogue-admin";
import { catalogueResponse } from "@/lib/catalogue-http";
import { readJson } from "@/lib/http";

/** Business settings, e.g. the default retailer margin. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "catalogue.view_private_prices");
  if (!auth.ok) return auth.response;
  const settings = Object.fromEntries(
    await Promise.all((Object.keys(SETTINGS) as SettingKey[]).map(async (key) => [key, { ...SETTINGS[key], value: await getSetting(auth.db, key) }])),
  );
  return Response.json({ settings }, { headers: { "cache-control": "no-store" } });
}

/** Body: { key, value } */
export async function POST(request: Request) {
  const auth = await requireStaff(request, "settings.manage");
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const { key, value } = (body.value ?? {}) as { key?: unknown; value?: unknown };
  return catalogueResponse(await saveSetting(auth.db, auth.staff, key, value));
}
