import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt } from "node:crypto";

/*
 * Time-based one-time passwords (RFC 6238) for two-factor sign-in, and the recovery codes that
 * stand in for a lost phone. Pure: no database, no clock except the `now` you pass.
 * Authenticator apps (Google Authenticator, Authy, 1Password...) all speak this: SHA-1, 6 digits, 30 s.
 */
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Accept the code one step either side of now, so a slow typist or a drifting phone clock still works. */
export const TOTP_WINDOW = 1;
export const RECOVERY_CODE_COUNT = 10;

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index === -1) throw new Error("Not a base32 string");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A fresh 160-bit secret, base32 (what authenticator apps expect). */
export const generateTotpSecret = (): string => base32Encode(randomBytes(20));

function hotp(secret: Buffer, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", secret).update(message).digest();
  const offset = hmac[hmac.length - 1] & 15;
  const binary =
    ((hmac[offset] & 127) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

export const totpStep = (now: number = Date.now()): number => Math.floor(now / 1000 / TOTP_PERIOD_SECONDS);

/** The code an authenticator app shows for this secret at this time. */
export const totpCode = (secret: string, now: number = Date.now()): string =>
  hotp(base32Decode(secret), totpStep(now));

/**
 * The time step this code is valid for, or null. A step at or before `lastStep` is refused: a code
 * works once, so one that was watched over a shoulder or phished cannot be replayed.
 */
export function verifyTotp(
  secret: string,
  code: string,
  { now = Date.now(), lastStep = -1 }: { now?: number; lastStep?: number } = {}
): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const key = base32Decode(secret);
  const current = totpStep(now);
  let match: number | null = null;
  // No early exit: every step is checked, so timing says nothing about which one matched.
  for (let step = current - TOTP_WINDOW; step <= current + TOTP_WINDOW; step++) {
    if (hotp(key, step) === code && step > lastStep) match = step;
  }
  return match;
}

/** The `otpauth://` link an authenticator reads from a QR code (and opens directly when tapped on a phone). */
export function otpauthUri({ secret, account, issuer }: { secret: string; account: string; issuer: string }): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/** What someone types: "123 456" and "123-456" both mean 123456. */
export const cleanCode = (input: unknown): string => (typeof input === "string" ? input.replace(/[\s-]/g, "") : "");

export const looksLikeTotp = (input: unknown): boolean => /^\d{6}$/.test(cleanCode(input));

// No 0/o/1/l/i: nothing that can be misread when copied from paper.
const RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** "abcde-fghjk": ten characters in two groups, easy to read out and type. */
export function generateRecoveryCodes(count: number = RECOVERY_CODE_COUNT): string[] {
  const group = () => Array.from({ length: 5 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join("");
  return Array.from({ length: count }, () => `${group()}-${group()}`);
}

/** The canonical form of a typed recovery code, or null when it cannot be one. */
export function normalizeRecoveryCode(input: unknown): string | null {
  const text = typeof input === "string" ? input.toLowerCase().replace(/[\s-]/g, "") : "";
  if (!new RegExp(`^[${RECOVERY_ALPHABET}]{10}$`).test(text)) return null;
  return `${text.slice(0, 5)}-${text.slice(5)}`;
}

/** The secret is stored encrypted, so a copy of the database alone cannot produce codes. AES-256-GCM. */
export function encryptSecret(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((part) => part.toString("base64url")).join(".");
}

export function decryptSecret(stored: string, key: Buffer): string {
  const [iv, tag, body] = stored.split(".").map((part) => Buffer.from(part, "base64url"));
  if (!iv || !tag || !body) throw new Error("Malformed secret");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}
