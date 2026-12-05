import { getDb } from "../db";
import { runDueJobs } from "./jobs";
import { expireHolds } from "./payments";

const KEY = "__kfDevWorker";

export function startDevWorker(intervalMs = 30_000): void {
  const g = globalThis as typeof globalThis & { [KEY]?: ReturnType<typeof setInterval> };
  if (g[KEY]) return;
  let running = false;
  g[KEY] = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const db = await getDb();
      await expireHolds(db);
      await runDueJobs(db);
    } catch (error) {
      console.error("[dev-worker]", error);
    } finally {
      running = false;
    }
  }, intervalMs);
  g[KEY].unref?.();
}
