/** Database TLS: a CA file turns on full certificate verification. TEST certificate text only. */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { libpqTls, pgSsl } from "@/lib/db/tls";

describe("database TLS", () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "kf-tls-")), "ca.pem");
  writeFileSync(file, "-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n");

  it("leaves TLS to the connection string without a CA file", () => {
    expect(pgSsl("postgres://u@h/db", {})).toBeUndefined();
    expect(libpqTls({})).toEqual({});
  });

  it("verifies against the CA file when one is given", () => {
    expect(pgSsl("postgres://u@h/db", { DATABASE_CA_FILE: file })).toEqual({ ca: expect.stringContaining("BEGIN CERTIFICATE"), rejectUnauthorized: true });
    expect(libpqTls({ DATABASE_CA_FILE: file })).toEqual({ PGSSLMODE: "verify-full", PGSSLROOTCERT: file });
  });

  it("refuses sslmode in the URL, which would override verification", () => {
    expect(() => pgSsl("postgres://u@h/db?sslmode=require", { DATABASE_CA_FILE: file })).toThrow(/sslmode/);
  });
});
