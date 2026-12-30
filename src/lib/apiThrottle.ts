import { UNKNOWN_ADDRESS, type ThrottleRule } from "@/lib/authThrottle";

/**
 * Limits for API traffic in general, applied by the proxy and counted in MongoDB with the same
 * limiter as sign-in (so every serverless instance shares one count, and no extra service is needed).
 *
 * A signed-in caller is counted as the account, not the address: a campus or office network shares
 * one address, and counting by address would throttle everyone behind it together. A visitor is
 * counted by address, and only when the address is known (see `clientAddress`).
 */

export const USER_LIMIT_PER_MINUTE = 600;
export const VISITOR_LIMIT_PER_MINUTE = 120;
/** `/api/getuser` is called once per page load; it is the cheapest way to probe for a session. */
export const GETUSER_LIMIT_PER_MINUTE = 30;

/**
 * Invite links: a preview is open to anyone who holds a link (no sign-in) and a join changes a
 * group, so both are counted far more tightly than ordinary traffic. A real person opens a link or
 * two a minute. The link itself is 192 random bits, so this is about cost and noise, not guessing.
 */
export const INVITE_LIMIT_PER_MINUTE = 20;

/**
 * Search and hashtag pages scan captions, which no index can serve, so each distinct term costs
 * real work. A person types a few searches a minute; this stops one caller from sweeping terms.
 */
export const SEARCH_LIMIT_PER_MINUTE = 30;

/** Server-to-server calls, each with its own proof of who is calling: the socket server, Paystack. */
const EXEMPT_PREFIXES = ["/api/push/send", "/api/webhooks/paystack"];

export function isThrottledApiPath(pathname: string): boolean {
  if (pathname !== "/api" && !pathname.startsWith("/api/")) return false;
  return !EXEMPT_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

export function apiThrottleRules(pathname: string, userId: string | null, address: string): ThrottleRule[] {
  const subject = userId ? `user:${userId}` : address !== UNKNOWN_ADDRESS ? `address:${address}` : null;
  if (!subject) return [];
  const rules: ThrottleRule[] = [
    {
      name: userId ? "api-user" : "api-address",
      subject,
      limit: userId ? USER_LIMIT_PER_MINUTE : VISITOR_LIMIT_PER_MINUTE,
      windowSeconds: 60,
    },
  ];
  if (pathname.startsWith("/api/invites/")) {
    rules.push({ name: "api-invite", subject, limit: INVITE_LIMIT_PER_MINUTE, windowSeconds: 60 });
  }
  if (pathname === "/api/search" || pathname === "/api/chats/search" || pathname.startsWith("/api/hashtag/")) {
    rules.push({ name: "api-search", subject, limit: SEARCH_LIMIT_PER_MINUTE, windowSeconds: 60 });
  }
  if (pathname === "/api/getuser") {
    rules.push({ name: "api-getuser", subject, limit: GETUSER_LIMIT_PER_MINUTE, windowSeconds: 60 });
  }
  return rules;
}
