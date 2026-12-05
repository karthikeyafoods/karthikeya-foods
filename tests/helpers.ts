import { openDatabase } from "@/lib/db";

/** A fresh, fully migrated in-memory Postgres for one test file. */
export async function freshDb() {
  const handle = openDatabase("pglite:memory");
  await handle.migrate();
  return handle;
}

/** Fixed clock: the sign-off date, so date-based rules do not drift. */
export const SIGNOFF_DAY = Date.parse("2026-12-05T06:00:00Z");
