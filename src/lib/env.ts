/**
 * Environment settings. Staging and production each get their own database,
 * secrets and provider keys (sign-off: separate staging and production credentials).
 *
 * development / test: an embedded PGlite database is allowed and dev-only
 *   secrets are filled in so the app runs with no setup.
 * staging / production: everything must be supplied, and the embedded
 *   database is refused.
 */

export const APP_ENVS = ["development", "test", "staging", "production"] as const;
export type AppEnv = (typeof APP_ENVS)[number];

export type Env = {
  appEnv: AppEnv;
  /** postgres://… for a server, or pglite:<dir> / pglite:memory for embedded. */
  databaseUrl: string;
  /** At least 32 characters. Encrypts staff MFA secrets. */
  authSecret: string;
  paymentWebhookSecret: string | null;
  /** Secure cookies everywhere except plain-http local development. */
  secureCookies: boolean;
  /** Public origin used in the sitemap and pack QR codes, e.g. https://karthikeyafoods.in */
  siteUrl: string;
};

const DEV_AUTH_SECRET = "development-only-secret-do-not-use-anywhere-else";

export class EnvError extends Error {}

export function parseEnv(source: Record<string, string | undefined>): Env {
  const rawAppEnv = source.APP_ENV ?? (source.NODE_ENV === "test" ? "test" : "development");
  if (!(APP_ENVS as readonly string[]).includes(rawAppEnv)) {
    throw new EnvError(`APP_ENV must be one of ${APP_ENVS.join(", ")}.`);
  }
  const appEnv = rawAppEnv as AppEnv;
  const deployed = appEnv === "staging" || appEnv === "production";

  const databaseUrl =
    source.DATABASE_URL ?? (appEnv === "test" ? "pglite:memory" : deployed ? "" : "pglite:./.data/dev");
  if (!databaseUrl) throw new EnvError(`DATABASE_URL is required when APP_ENV=${appEnv}.`);
  if (deployed && databaseUrl.startsWith("pglite:")) {
    throw new EnvError(`The embedded database is for development only. Set a PostgreSQL DATABASE_URL for ${appEnv}.`);
  }
  if (!databaseUrl.startsWith("pglite:") && !/^postgres(ql)?:\/\//.test(databaseUrl)) {
    throw new EnvError("DATABASE_URL must start with postgres://, postgresql:// or pglite:.");
  }

  const authSecret = source.AUTH_SECRET ?? (deployed ? "" : DEV_AUTH_SECRET);
  if (authSecret.length < 32) throw new EnvError("AUTH_SECRET must be at least 32 characters.");
  if (deployed && authSecret === DEV_AUTH_SECRET) {
    throw new EnvError("AUTH_SECRET is the development value. Generate a new one for this environment.");
  }

  const paymentWebhookSecret = source.PAYMENT_WEBHOOK_SECRET || null;
  if (appEnv === "production" && paymentWebhookSecret && /test/i.test(paymentWebhookSecret)) {
    throw new EnvError("PAYMENT_WEBHOOK_SECRET looks like a test key. Production needs the live key.");
  }

  const siteUrl = (source.SITE_URL ?? (deployed ? "" : "http://localhost:3000")).replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]+$/.test(siteUrl)) {
    throw new EnvError(`SITE_URL must be the site origin, e.g. https://example.com${deployed ? `, and is required when APP_ENV=${appEnv}` : ""}.`);
  }
  if (deployed && !siteUrl.startsWith("https://")) throw new EnvError("SITE_URL must use https outside development.");

  return {
    appEnv,
    databaseUrl,
    authSecret,
    paymentWebhookSecret,
    secureCookies: deployed,
    siteUrl,
  };
}

let cached: Env | undefined;

export function env(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
