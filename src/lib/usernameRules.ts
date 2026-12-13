/** What a username may be. Used by sign-up and by the profile editor, so the two cannot drift. */

/** Two names that differ only in case are the same name (`Ada` and `ada` would share one profile URL). */
export const USERNAME_COLLATION = { locale: "en", strength: 2 } as const;

export const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;
export const USERNAME_RULE_MESSAGE = "Username must be 3-20 letters, numbers or underscores";

/** Every top-level route (`/[username]` would be shadowed by it) and a few names that read as official. */
export const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  "home", "explore", "chats", "compose", "accounts", "account", "general", "notifications",
  "bookmarks", "api", "settings", "edit", "admin", "login", "signup", "logout", "status", "scheduled",
  "about", "auth", "developers", "feedback", "hashtag", "help-support", "help", "support", "invite",
  "jobs", "locations", "offline", "postgres", "press", "privacy", "providers", "search", "terms",
  "trending", "velo", "oyagist", "root", "administrator", "moderator", "staff", "official", "null", "undefined",
]);

export const isReservedUsername = (username: string) => RESERVED_USERNAMES.has(username.toLowerCase());

/** An error message, or null when the username is acceptable. */
export function usernameError(username: unknown): string | null {
  if (typeof username !== "string" || !USERNAME_REGEX.test(username)) return USERNAME_RULE_MESSAGE;
  if (isReservedUsername(username)) return "That username is not available";
  return null;
}
