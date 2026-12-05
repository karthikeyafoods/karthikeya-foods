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
  /** Razorpay keys. Null in development/test means the built-in test gateway is used. */
  razorpay: { keyId: string; keySecret: string; webhookSecret: string } | null;
  /** Minutes stock is held while a customer pays (sign-off: start at 15). */
  holdMinutes: number;
  /** Bearer secret for the scheduled /api/cron/tick call. Null disables the endpoint. */
  cronSecret: string | null;
  /** Secure cookies everywhere except plain-http local development. */
  secureCookies: boolean;
  /** Public origin used in the sitemap and pack QR codes, e.g. https://karthikeyafoods.in */
  siteUrl: string;
  /** Development only: STAFF_MFA=off signs staff in with a password alone. Never allowed elsewhere. */
  skipStaffMfa: boolean;
  /** Resend email. Null means messages are recorded but not sent. */
  email: { resendApiKey: string; from: string; replyTo: string | null } | null;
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

  const keyId = source.RAZORPAY_KEY_ID || "";
  const keySecret = source.RAZORPAY_KEY_SECRET || "";
  const webhookSecret = source.RAZORPAY_WEBHOOK_SECRET || "";
  const anyRazorpay = Boolean(keyId || keySecret || webhookSecret);
  if (anyRazorpay && !(keyId && keySecret && webhookSecret)) {
    throw new EnvError("Set all three of RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET, or none.");
  }
  if (appEnv === "production" && anyRazorpay && !keyId.startsWith("rzp_live_")) {
    throw new EnvError("Production needs the live Razorpay key (rzp_live_…).");
  }
  if (appEnv === "staging" && anyRazorpay && !keyId.startsWith("rzp_test_")) {
    throw new EnvError("Staging must use the Razorpay test key (rzp_test_…), never the live one.");
  }
  const razorpay = anyRazorpay ? { keyId, keySecret, webhookSecret } : null;

  const holdMinutes = source.HOLD_MINUTES ? Number(source.HOLD_MINUTES) : 15;
  if (!Number.isInteger(holdMinutes) || holdMinutes < 5 || holdMinutes > 120) {
    throw new EnvError("HOLD_MINUTES must be a whole number from 5 to 120.");
  }

  const cronSecret = source.CRON_SECRET || null;
  if (cronSecret && cronSecret.length < 24) throw new EnvError("CRON_SECRET must be at least 24 characters.");

  const siteUrl = (source.SITE_URL ?? (deployed ? "" : "http://localhost:3000")).replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]+$/.test(siteUrl)) {
    throw new EnvError(`SITE_URL must be the site origin, e.g. https://example.com${deployed ? `, and is required when APP_ENV=${appEnv}` : ""}.`);
  }
  if (deployed && !siteUrl.startsWith("https://")) throw new EnvError("SITE_URL must use https outside development.");

  const staffMfa = (source.STAFF_MFA || "on").toLowerCase();
  if (staffMfa !== "on" && staffMfa !== "off") throw new EnvError("STAFF_MFA must be on or off.");
  if (staffMfa === "off" && appEnv !== "development") {
    throw new EnvError("STAFF_MFA=off is for local development only. Staff need their authenticator app in staging and production.");
  }
  const skipStaffMfa = staffMfa === "off";

  const resendApiKey = source.RESEND_API_KEY || "";
  const from = (source.EMAIL_FROM || "").trim();
  const replyTo = (source.EMAIL_REPLY_TO || "").trim() || null;
  if (Boolean(resendApiKey) !== Boolean(from)) throw new EnvError("Set both RESEND_API_KEY and EMAIL_FROM, or neither.");
  if (resendApiKey && !resendApiKey.startsWith("re_")) throw new EnvError("RESEND_API_KEY should start with re_.");
  const address = /^(?:[^<>]+<)?\s*([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)\s*>?$/;
  if (from && !address.test(from)) throw new EnvError('EMAIL_FROM must be an address, e.g. "Karthikeya Foods <orders@example.com>".');
  if (replyTo && !address.test(replyTo)) throw new EnvError("EMAIL_REPLY_TO must be an email address.");
  const email = resendApiKey ? { resendApiKey, from, replyTo } : null;

  return {
    appEnv,
    databaseUrl,
    authSecret,
    razorpay,
    holdMinutes,
    cronSecret,
    secureCookies: deployed,
    siteUrl,
    skipStaffMfa,
    email,
  };
}

let cached: Env | undefined;

export function env(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
