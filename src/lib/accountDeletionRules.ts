/** Rules for deleting an account. Safe to import in the browser. */

/** The account goes this long after the request; until then the owner can change their mind. */
export const DELETION_HOLD_DAYS = 14;
export const DELETION_HOLD_MS = DELETION_HOLD_DAYS * 24 * 60 * 60 * 1000;
/** How long an emailed confirmation code works. */
export const DELETION_CODE_TTL_MS = 10 * 60 * 1000;

type Account = { password?: unknown; providers?: unknown; role?: unknown };

/** Why this account can't delete itself, or null. */
export const deletionBlocker = (user: Account): string | null =>
  user.role === "admin" ? "Admin accounts can't be deleted here. Ask another admin to remove your admin role first." : null;

/**
 * How the owner proves it is them. Someone who signs in with Google may have no password, or not
 * remember one, so they get a code by email instead.
 */
export function deletionProof(user: Account): "password" | "code" {
  const providers = user.providers && typeof user.providers === "object" ? Object.keys(user.providers) : [];
  return typeof user.password === "string" && user.password && providers.length === 0 ? "password" : "code";
}
