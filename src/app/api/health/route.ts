import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { health, release } from "@/lib/ops";
import { safeEqual } from "@/lib/store/common";

/**
 * GET /api/health. Anyone gets status, release and environment (for uptime
 * checks and to confirm a deploy or rollback). With
 * `Authorization: Bearer $CRON_SECRET` the reply adds the checks behind the
 * operating targets. 503 when the database is unreachable or behind.
 */
export async function GET(request: Request) {
  await connection();
  const headers = { "cache-control": "no-store" };
  const secret = env().cronSecret;
  const given = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const detailed = secret != null && given !== "" && safeEqual(given, secret);
  const base = { release: release(), environment: env().appEnv, time: new Date().toISOString() };
  try {
    const report = await health(await getDb());
    const status = report.status === "down" ? 503 : 200;
    return Response.json(detailed ? { ...base, ...report } : { ...base, status: report.status }, { status, headers });
  } catch {
    return Response.json({ ...base, status: "down", ...(detailed ? { problems: ["Database unreachable."] } : {}) }, { status: 503, headers });
  }
}
