import { requireStaff } from "@/lib/auth/request";
import { env } from "@/lib/env";
import { health, release } from "@/lib/ops";

/** Release, environment and the detailed health checks, for the Settings → System screen. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "settings.manage");
  if (!auth.ok) return auth.response;
  const report = await health(auth.db);
  return Response.json({ release: release(), environment: env().appEnv, time: new Date().toISOString(), ...report }, { headers: { "cache-control": "no-store" } });
}
