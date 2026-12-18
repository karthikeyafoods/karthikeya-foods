import { requireStaff } from "@/lib/auth/request";
import { listNotifications } from "@/lib/store/oversight";

/** The latest 100 messages sent to customers, addresses masked. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "settings.manage");
  if (!auth.ok) return auth.response;
  return Response.json({ notifications: await listNotifications(auth.db) }, { headers: { "cache-control": "no-store" } });
}
