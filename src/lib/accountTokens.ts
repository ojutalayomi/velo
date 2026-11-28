import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * One-time secrets for account flows (password reset, "this browser started the sign-up"). The
 * secret goes to the person (an email link or a cookie); only its SHA-256 is stored, so a copy of
 * the database cannot be used to reset anyone's password. 256 random bits, so no salt or slow hash.
 */

export const RESET_TTL_MS = 60 * 60 * 1000;

/** The cookie that ties a confirmation link to the browser that signed up. */
export const SIGNUP_COOKIE = "velo_signup";
export const SIGNUP_COOKIE_PATH = "/accounts/confirm-email";
export const SIGNUP_COOKIE_MAX_AGE = 60 * 60;

export const newSecret = () => randomBytes(32).toString("base64url");

export const hashSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");

/** 32 bytes in base64url is always 43 characters. Anything else cannot be one of ours. */
export const looksLikeSecret = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);

/** Does this secret hash to the stored value? Constant-time. */
export function secretMatches(secret: unknown, storedHash: unknown): boolean {
  if (!looksLikeSecret(secret) || typeof storedHash !== "string") return false;
  const a = Buffer.from(hashSecret(secret), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signupCookie(secret: string) {
  return {
    name: SIGNUP_COOKIE,
    value: secret,
    options: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax" as const,
      path: SIGNUP_COOKIE_PATH,
      maxAge: SIGNUP_COOKIE_MAX_AGE,
    },
  };
}
