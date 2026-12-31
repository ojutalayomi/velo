/**
 * Read-only mode. An admin can put the whole site, or one account, into read-only: people can
 * still read and sign in, but anything that creates or changes content is refused. Mirrors
 * `velo-socket/src/lib/readOnly.ts` (keep in step). Pure: the database reads live in `readOnlyState.ts`.
 */
export const SITE_SETTINGS_ID = "site";
export const MAX_READ_ONLY_MESSAGE = 200;
export const DEFAULT_SITE_MESSAGE = "OyaGist is in read-only mode right now. You can read, but not post or send.";
export const USER_READ_ONLY_MESSAGE = "Your account is read-only. You can read, but not post or send.";

/** `admin`: admins are exempt from the site switch (so they can lift it), not from their own account switch. */
export type ReadOnlyState = { site: boolean; siteMessage?: string; user: boolean; admin?: boolean };

/** The reason a write is refused, or null when it may go ahead. The site message wins over the account one. */
export function readOnlyReason(state: ReadOnlyState): string | null {
  if (state.site && !state.admin) return state.siteMessage?.trim() || DEFAULT_SITE_MESSAGE;
  if (state.user) return USER_READ_ONLY_MESSAGE;
  return null;
}

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * API areas that keep working in read-only mode: signing in and out, passkeys, the admin tools
 * (so the switch can be lifted), safety actions (report, mute, block), notifications and push
 * setup, calls plumbing, analytics beacons.
 */
const EXEMPT_PREFIXES = [
  "/api/auth",
  "/api/logout",
  "/api/passkey",
  "/api/2fa",
  "/api/socket-token",
  "/api/forgot-password",
  "/api/account/email/cancel",
  "/api/account/delete", // leaving, or changing your mind, is always possible
  "/api/reset-password",
  "/api/admin",
  "/api/site-status",
  "/api/push",
  "/api/notifications",
  "/api/analytics",
  "/api/call",
  "/api/calls",
  "/api/chat-lock",
  "/api/csp-report",
  "/api/getuser",
  "/api/reports",
  "/api/mutes",
  "/api/blocks",
  "/api/support-tickets",
  // Someone who has paid must get their badge, and must always be able to stop being charged.
  "/api/webhooks",
  "/api/verification/confirm",
  "/api/verification/auto-renew",
];

/** Whether this request would create or change something, and so must stop in read-only mode. */
export function isBlockedWhenReadOnly(method: string, pathname: string): boolean {
  if (!WRITE_METHODS.has(method.toUpperCase())) return false;
  return !EXEMPT_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

/** Trims and bounds an admin-typed message; empty means "use the default". */
export function cleanReadOnlyMessage(input: unknown): string {
  return typeof input === "string" ? input.trim().slice(0, MAX_READ_ONLY_MESSAGE) : "";
}
