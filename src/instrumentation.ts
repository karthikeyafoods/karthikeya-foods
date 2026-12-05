/**
 * Development only: run the store worker (hold expiry, queued messages) every
 * 30 seconds, so the store behaves without a scheduler. Staging and
 * production call /api/cron/tick from their scheduler instead.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { env } = await import("./lib/env");
  if (env().appEnv !== "development") return;
  const { startDevWorker } = await import("./lib/store/dev-worker");
  startDevWorker();
}
