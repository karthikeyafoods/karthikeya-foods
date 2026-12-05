import { describe, expect, it } from "vitest";
import { parseEnv } from "@/lib/env";

const strongSecret = "x".repeat(48);

describe("environment separation", () => {
  it("runs development with no setup, on the embedded database", () => {
    const env = parseEnv({});
    expect(env.appEnv).toBe("development");
    expect(env.databaseUrl).toBe("pglite:./.data/dev");
    expect(env.secureCookies).toBe(false);
  });

  it("refuses the embedded database in staging and production", () => {
    for (const APP_ENV of ["staging", "production"]) {
      expect(() => parseEnv({ APP_ENV, DATABASE_URL: "pglite:./x", AUTH_SECRET: strongSecret })).toThrow(/development only/);
    }
  });

  it("requires a database URL and a real secret when deployed", () => {
    expect(() => parseEnv({ APP_ENV: "staging", AUTH_SECRET: strongSecret })).toThrow(/DATABASE_URL is required/);
    expect(() => parseEnv({ APP_ENV: "staging", DATABASE_URL: "postgres://db/stage" })).toThrow(/AUTH_SECRET/);
    expect(() =>
      parseEnv({
        APP_ENV: "production",
        DATABASE_URL: "postgres://db/prod",
        AUTH_SECRET: "development-only-secret-do-not-use-anywhere-else",
      }),
    ).toThrow(/development value/);
  });

  it("keeps Razorpay test and live keys in their own environments", () => {
    const base = { DATABASE_URL: "postgres://db/x", AUTH_SECRET: strongSecret, SITE_URL: "https://x.test" };
    const keys = (id: string) => ({ RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: "secret", RAZORPAY_WEBHOOK_SECRET: "hook" });
    expect(() => parseEnv({ APP_ENV: "production", ...base, ...keys("rzp_test_abc") })).toThrow(/live Razorpay key/);
    expect(() => parseEnv({ APP_ENV: "staging", ...base, ...keys("rzp_live_abc") })).toThrow(/test key/);
    expect(() => parseEnv({ APP_ENV: "staging", ...base, RAZORPAY_KEY_ID: "rzp_test_abc" })).toThrow(/all three/);
    expect(parseEnv({ APP_ENV: "staging", ...base, ...keys("rzp_test_abc") }).razorpay?.keyId).toBe("rzp_test_abc");
    expect(parseEnv({}).razorpay).toBeNull();
  });

  it("holds stock for 15 minutes unless configured", () => {
    expect(parseEnv({}).holdMinutes).toBe(15);
    expect(parseEnv({ HOLD_MINUTES: "20" }).holdMinutes).toBe(20);
    expect(() => parseEnv({ HOLD_MINUTES: "1" })).toThrow(/HOLD_MINUTES/);
  });

  it("uses secure cookies when deployed", () => {
    const env = parseEnv({ APP_ENV: "staging", DATABASE_URL: "postgres://db/stage", AUTH_SECRET: strongSecret, SITE_URL: "https://staging.example.test" });
    expect(env.secureCookies).toBe(true);
  });
});
