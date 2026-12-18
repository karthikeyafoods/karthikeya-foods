/**
 * TLS for a server database. When DATABASE_CA_FILE names a PEM bundle (for
 * Amazon RDS, the published global bundle), connections verify the server's
 * certificate against it and refuse anything else. Without it, the
 * connection string decides (Railway's private network needs no TLS).
 */
import { readFileSync } from "node:fs";

type Source = Record<string, string | undefined>;

export function pgSsl(databaseUrl: string, source: Source = process.env): { ca: string; rejectUnauthorized: true } | undefined {
  const file = source.DATABASE_CA_FILE;
  if (!file) return undefined;
  // node-postgres lets sslmode in the URL override these options, which would silently weaken them.
  if (/[?&]sslmode=/i.test(databaseUrl)) throw new Error("Remove sslmode from DATABASE_URL when DATABASE_CA_FILE is set; the CA file turns on full verification.");
  return { ca: readFileSync(file, "utf8"), rejectUnauthorized: true };
}

/** The same rule for pg_dump and pg_restore (libpq). */
export function libpqTls(source: Source = process.env): Record<string, string> {
  return source.DATABASE_CA_FILE ? { PGSSLMODE: "verify-full", PGSSLROOTCERT: source.DATABASE_CA_FILE } : {};
}
