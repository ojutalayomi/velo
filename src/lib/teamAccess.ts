import type { TeamAccess } from "@/lib/teamRules";

/**
 * Which requests a team member may make while acting as the organization. The proxy asks this for every
 * API call of such a session. Anything not listed is refused, so a new route is closed to members until
 * it is added here (`teamAccess.test.ts` lists every route of the app, and what members may do with it).
 *
 * Owner only, so not listed: password, email, two-factor, passkeys, devices, privacy settings,
 * notification settings, verification and payments, chat lock, deleting the account, the admin tools.
 */
type Need = "any" | "chat" | "admin";
type Rule = [path: string, need: Need, write?: Need];

/** The first match wins. `*` is one part of the path; a rule also covers everything below it. */
const RULES: Rule[] = [
  // Messages and calls
  ["/api/chats", "chat"],
  ["/api/chat-files", "chat"],
  ["/api/calls", "chat"],
  ["/api/call", "chat"],
  ["/api/invites", "chat"],
  ["/api/post-share/chat", "chat"],
  ["/api/statuses/forward", "chat"],
  ["/api/statuses/*/reply", "chat"],
  ["/api/statuses/*/reply-chat", "chat"],
  // Posting and reading
  ["/api/posts", "any"],
  ["/api/post", "any"],
  ["/api/comments", "any"],
  ["/api/bookmarks", "any"],
  ["/api/polls", "any"],
  ["/api/statuses", "any"],
  ["/api/upload", "any"],
  ["/api/explore", "any"],
  ["/api/search", "any"],
  ["/api/hashtag", "any"],
  ["/api/trends", "any"],
  ["/api/users", "any"],
  ["/api/status", "any"],
  ["/api/geocode", "any"],
  ["/api/analytics", "any"],
  ["/api/announcements", "any"],
  ["/api/badges", "any"],
  ["/api/notifications", "any"], // entries about chats are left out for members without chats
  ["/api/verification/about", "any"],
  // The organization and the people around it
  ["/api/follow", "any"],
  ["/api/follow-requests", "any", "admin"],
  ["/api/affiliation", "any", "admin"],
  ["/api/mutes", "any", "admin"],
  ["/api/blocks", "any", "admin"],
  ["/api/reports", "any"],
  ["/api/support-tickets", "any"],
  ["/api/team", "any"], // checks the role itself
  ["/api/user/update", "any"], // checks the role and the fields itself
  // The app itself, and signing in or out
  ["/api/getuser", "any"],
  ["/api/socket-token", "any"],
  ["/api/site-status", "any"],
  ["/api/logout", "any"],
  ["/api/auth", "any"],
  ["/api/signup", "any"],
  ["/api/forgot-password", "any"],
  ["/api/reset-password", "any"],
  ["/api/passkey/authenticate", "any"],
  ["/api/2fa/verify-login", "any"],
  ["/api/push/public-key", "any"],
  ["/api/push/subscribe", "any"], // belongs to the person, not the organization
  ["/api/csp-report", "any"],
  // Called by other servers with their own secret
  ["/api/push/send", "any"],
  ["/api/cron", "any"],
  ["/api/webhooks", "any"],
];

const covers = (rule: string, path: string[]): boolean => {
  const parts = rule.split("/");
  return path.length >= parts.length && parts.every((part, i) => part === "*" || part === path[i]);
};

const isRead = (method: string) => ["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());

export function teamMayCall(access: TeamAccess, method: string, pathname: string): boolean {
  let path: string[];
  try {
    // Compared the way the router reads it: an encoded letter must not slip past a rule.
    path = pathname.split("/").map(decodeURIComponent);
  } catch {
    return false;
  }
  while (path.length > 2 && path.at(-1) === "") path.pop();
  // Sign-in by password, and reading the privacy settings the screens need, are exact: nothing below them.
  const exact = path.join("/");
  if (exact === "/api/user") return true;
  if (exact === "/api/user/settings") return isRead(method);

  const rule = RULES.find(([prefix]) => covers(prefix, path));
  if (!rule) return false;
  const need = isRead(method) ? rule[1] : (rule[2] ?? rule[1]);
  return need === "any" || (need === "chat" ? access.chats : access.role === "admin");
}

/** Requests that must work even when the membership has just ended: going back to one's own account. */
export const worksWithoutMembership = (pathname: string): boolean => pathname === "/api/team/switch" || pathname === "/api/logout";

export const TEAM_REFUSED = "Your role in this team doesn't allow that.";
