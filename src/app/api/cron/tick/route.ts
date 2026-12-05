import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { errorJson } from "@/lib/http";
import { safeEqual } from "@/lib/store/common";
import { runDueJobs } from "@/lib/store/jobs";
import { expireHolds } from "@/lib/store/payments";

/**
 * The scheduler calls this every minute with `Authorization: Bearer $CRON_SECRET`:
 * it releases ended stock holds (after asking the payment provider) and sends queued messages.
 */
async function tick(request: Request) {
  await connection();
  const secret = env().cronSecret;
  const given = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!secret || !safeEqual(given, secret)) return errorJson(401, "unauthorised", "Unauthorised.");
  const db = await getDb();
  const holds = await expireHolds(db);
  const jobs = await runDueJobs(db);
  return Response.json({ ok: true, holds, jobs });
}

export const GET = tick;
export const POST = tick;
