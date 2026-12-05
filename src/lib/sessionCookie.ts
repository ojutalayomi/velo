/**
 * How long a sign-in lasts and how the `velo_12` cookie is set. One place, so the token's own
 * expiry, the `Tokens` row, the cookie and the sign-out cookie can never disagree.
 *
 * - Lifetime: 12 days, from the moment of sign-in.
 * - `SameSite=Lax`, not Strict. A Strict cookie is withheld from any navigation the browser
 *   considers cross-site, and opening an installed app from the home screen (iOS in particular)
 *   counts as one. The cookie was left off the first request to `/home`, the proxy saw a visitor,
 *   and the person was sent to the login page on every launch. Lax is still withheld from
 *   cross-site sub-requests and form posts, so state-changing requests stay protected; it is only
 *   sent on top-level GET navigations, which here never change anything.
 * - Persistent (`Max-Age`), httpOnly and Secure: the browser keeps it across restarts, scripts
 *   cannot read it, and an installed app's cookie jar is not subject to the 7-day cap that
 *   Safari puts on storage written by scripts.
 */
export const SESSION_COOKIE = "velo_12";
export const SESSION_DAYS = 12;
export const SESSION_SECONDS = SESSION_DAYS * 24 * 60 * 60;
export const SESSION_MS = SESSION_SECONDS * 1000;
/** The value for `jose`'s `setExpirationTime`. */
export const SESSION_JWT_EXPIRY = `${SESSION_DAYS}d`;

type SessionCookieOptions = {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax" | "none";
  maxAge: number;
  path: "/";
};

/**
 * Options for the cookie that holds a new session. In development the cookie is `SameSite=none`
 * (it must be `Secure`, which `next dev --experimental-https` allows) so a page served from another
 * local origin can still sign in; everywhere else it is Lax.
 */
export function sessionCookieOptions(env: string | undefined = process.env.NODE_ENV): SessionCookieOptions {
  return {
    httpOnly: true,
    secure: true,
    sameSite: env === "development" ? "none" : "lax",
    maxAge: SESSION_SECONDS,
    path: "/",
  };
}

/** Options that remove the cookie. Name, path and domain identify a cookie; the rest is for tidiness. */
export function clearedSessionCookieOptions(env: string | undefined = process.env.NODE_ENV) {
  return { ...sessionCookieOptions(env), maxAge: 0 };
}
