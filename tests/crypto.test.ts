import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  decryptSecret,
  encryptSecret,
  hashPassword,
  hotp,
  totpStep,
  verifyPassword,
  verifyTotp,
} from "@/lib/auth/crypto";

describe("TOTP", () => {
  const rfcSecret = Buffer.from("12345678901234567890");

  it("matches the RFC 6238 SHA-1 test vectors", () => {
    expect(hotp(rfcSecret, totpStep(59_000), 8)).toBe("94287082");
    expect(hotp(rfcSecret, totpStep(1_111_111_109_000), 8)).toBe("07081804");
    expect(hotp(rfcSecret, totpStep(1_234_567_890_000), 8)).toBe("89005924");
  });

  it("round-trips base32", () => {
    expect(base32Decode(base32Encode(rfcSecret)).equals(rfcSecret)).toBe(true);
  });

  it("accepts the current code once and refuses a replay", () => {
    const secret = base32Encode(rfcSecret);
    const now = 1_234_567_890_000;
    const code = hotp(rfcSecret, totpStep(now));
    const step = verifyTotp(secret, code, now, null);
    expect(step).toBe(totpStep(now));
    expect(verifyTotp(secret, code, now, step)).toBeNull();
    expect(verifyTotp(secret, "000000", now, null)).toBeNull();
    expect(verifyTotp(secret, "12345", now, null)).toBeNull();
  });
});

describe("passwords", () => {
  it("verifies the right password and rejects others", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
    expect(await verifyPassword("wrong horse battery", hash)).toBe(false);
  });

  it("refuses short passwords", async () => {
    await expect(hashPassword("short")).rejects.toThrow(/at least 12/);
  });
});

describe("secret encryption", () => {
  it("decrypts with the same key and fails with another", () => {
    const sealed = encryptSecret("JBSWY3DPEHPK3PXP", "k".repeat(40));
    expect(decryptSecret(sealed, "k".repeat(40))).toBe("JBSWY3DPEHPK3PXP");
    expect(() => decryptSecret(sealed, "z".repeat(40))).toThrow();
  });
});
