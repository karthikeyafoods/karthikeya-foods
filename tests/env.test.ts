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

  it("refuses a test payment key in production", () => {
    expect(() =>
      parseEnv({
        APP_ENV: "production",
        DATABASE_URL: "postgres://db/prod",
        AUTH_SECRET: strongSecret,
        PAYMENT_WEBHOOK_SECRET: "whsec_test_123",
      }),
    ).toThrow(/live key/);
  });

  it("uses secure cookies when deployed", () => {
    const env = parseEnv({ APP_ENV: "staging", DATABASE_URL: "postgres://db/stage", AUTH_SECRET: strongSecret, SITE_URL: "https://staging.example.test" });
    expect(env.secureCookies).toBe(true);
  });
});
