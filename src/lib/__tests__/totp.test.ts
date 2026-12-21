/** @jest-environment node */
import { randomBytes } from "node:crypto";

import {
  base32Decode,
  base32Encode,
  cleanCode,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  otpauthUri,
  totpCode,
  totpStep,
  verifyTotp,
} from "@/lib/totp";

// RFC 6238 appendix B: secret "12345678901234567890", SHA-1, 8 digits there; the last 6 are ours.
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("base32", () => {
  it("round-trips and ignores spaces, dashes and case", () => {
    const bytes = randomBytes(20);
    expect(base32Decode(base32Encode(bytes)).equals(bytes)).toBe(true);
    expect(base32Decode(base32Encode(Buffer.from("hi")).toLowerCase().replace(/(.{2})/g, "$1 ")).toString()).toBe("hi");
  });
  it("rejects characters outside the alphabet", () => {
    expect(() => base32Decode("0189")).toThrow();
  });
});

describe("totp", () => {
  it("matches the RFC 6238 test vectors", () => {
    expect(totpCode(RFC_SECRET, 59_000)).toBe("287082");
    expect(totpCode(RFC_SECRET, 1_111_111_109_000)).toBe("081804");
    expect(totpCode(RFC_SECRET, 2_000_000_000_000)).toBe("279037");
  });

  it("accepts the current code and one step either side, no more", () => {
    const now = 1_700_000_000_000;
    const at = (steps: number) => totpCode(RFC_SECRET, now + steps * 30_000);
    expect(verifyTotp(RFC_SECRET, at(0), { now })).toBe(totpStep(now));
    expect(verifyTotp(RFC_SECRET, at(-1), { now })).toBe(totpStep(now) - 1);
    expect(verifyTotp(RFC_SECRET, at(1), { now })).toBe(totpStep(now) + 1);
    expect(verifyTotp(RFC_SECRET, at(2), { now })).toBeNull();
    expect(verifyTotp(RFC_SECRET, at(-2), { now })).toBeNull();
  });

  it("refuses a code from a step that was already used", () => {
    const now = 1_700_000_000_000;
    const step = totpStep(now);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now), { now, lastStep: step })).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now), { now, lastStep: step - 1 })).toBe(step);
  });

  it("refuses anything that is not six digits", () => {
    for (const bad of ["", "12345", "1234567", "abcdef", "12 3456"]) expect(verifyTotp(RFC_SECRET, bad)).toBeNull();
  });

  it("makes secrets that decode to 20 bytes", () => {
    expect(base32Decode(generateTotpSecret())).toHaveLength(20);
  });
});

describe("otpauthUri", () => {
  it("carries the secret, issuer and account for an authenticator", () => {
    const uri = otpauthUri({ secret: "ABC234", account: "ayo@example.com", issuer: "OyaGist" });
    expect(uri.startsWith("otpauth://totp/OyaGist:ayo%40example.com?")).toBe(true);
    expect(uri).toContain("secret=ABC234");
    expect(uri).toContain("issuer=OyaGist");
    expect(uri).toContain("digits=6");
    expect(uri).toContain("period=30");
  });
});

describe("recovery codes", () => {
  it("makes distinct codes in the xxxxx-xxxxx form", () => {
    const codes = generateRecoveryCodes(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    for (const code of codes) expect(normalizeRecoveryCode(code)).toBe(code);
  });
  it("accepts typing without the dash, in capitals, with spaces", () => {
    expect(normalizeRecoveryCode("ABCDE FGHJK")).toBe("abcde-fghjk");
    expect(normalizeRecoveryCode("abcdefghjk")).toBe("abcde-fghjk");
  });
  it("refuses anything else, including look-alike characters and non-strings", () => {
    for (const bad of ["abcde-fghj", "abcde-fghjkk", "abcde-fghj0", "abcde-fghjl", "", 5, null]) {
      expect(normalizeRecoveryCode(bad)).toBeNull();
    }
  });
  it("cleans typed numeric codes", () => {
    expect(cleanCode(" 123-456 ")).toBe("123456");
    expect(cleanCode(123456)).toBe("");
  });
});

describe("secret encryption", () => {
  const key = randomBytes(32);
  it("round-trips, and a different key or a changed value cannot read it", () => {
    const stored = encryptSecret("JBSWY3DPEHPK3PXP", key);
    expect(stored).not.toContain("JBSWY3DP");
    expect(decryptSecret(stored, key)).toBe("JBSWY3DPEHPK3PXP");
    expect(() => decryptSecret(stored, randomBytes(32))).toThrow();
    const [iv, tag, body] = stored.split(".");
    expect(() => decryptSecret([iv, tag, body.slice(0, -2) + "AA"].join("."), key)).toThrow();
  });
  it("encrypts the same secret differently each time", () => {
    expect(encryptSecret("x", key)).not.toBe(encryptSecret("x", key));
  });
});
