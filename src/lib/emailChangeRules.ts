import validator from "validator";

import { normalizeEmail } from "@/lib/emailRules";

/** Pure rules for changing the address on an account. Safe to import in the browser. */

/** How long the link sent to the new address works. */
export const EMAIL_CHANGE_TTL_MS = 60 * 60 * 1000;

/**
 * After the new address confirms, the change waits this long before it applies. The old address
 * is told and can cancel in that time, so someone with a stolen session cannot switch it quietly.
 */
export const EMAIL_CHANGE_HOLD_MS = 24 * 60 * 60 * 1000;

export const EMAIL_CHANGES_OFF_MESSAGE = "Changing your email address is turned off right now.";

/** "ada.lovelace@example.com" -> "a***@example.com": enough to recognise, not enough to learn it. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  return `${email[0]}***${email.slice(at)}`;
}

/** The address as it will be stored, or the reason it cannot be used. */
export function validateNewEmail(
  raw: unknown,
  current: string
): { ok: true; email: string } | { ok: false; message: string } {
  if (typeof raw !== "string") return { ok: false, message: "Enter a valid email address" };
  const email = normalizeEmail(raw);
  if (!email || email.length > 254 || !validator.isEmail(email)) {
    return { ok: false, message: "Enter a valid email address" };
  }
  if (email === normalizeEmail(current)) {
    return { ok: false, message: "That is already your email address" };
  }
  return { ok: true, email };
}

/**
 * Why this account cannot change its address, or null. Signing in with Google finds the account by
 * its address, so changing it would cut the link and the next Google sign-in would start a new
 * account. An account with no password has nothing to prove it is the owner asking.
 */
export function emailChangeBlocker(user: { password?: unknown; providers?: unknown }): string | null {
  const providers = user.providers && typeof user.providers === "object" ? Object.keys(user.providers) : [];
  if (providers.length > 0) {
    return "Your email is tied to your Google sign-in, so it can't be changed here.";
  }
  if (typeof user.password !== "string" || !user.password) {
    return "Set a password first (use Forgot password on the sign-in page), then you can change your email.";
  }
  return null;
}
