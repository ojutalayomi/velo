/**
 * What the right sidebar should show for a page. Pure, so the rules can be tested.
 *
 * - `home`: the signed-in user's card, people to follow, trends.
 * - `profile` / `post`: someone else's page: people to follow (never that person), then trends.
 * - `hashtag`: who is posting about the tag, the other trends, then people to follow.
 * - `discover` (explore, search, trending, locations): trends first, no profile card.
 * - `other`: everything else (bookmarks, notifications, ...): same as home.
 */
export type SidebarContext =
  | { kind: "home" }
  | { kind: "profile"; username: string }
  | { kind: "post"; username: string }
  | { kind: "hashtag"; tag: string }
  | { kind: "discover" }
  | { kind: "other" };

const DISCOVER_ROUTES = new Set(["explore", "search", "trending", "locations"]);
// Top-level routes that are not a username. Anything else with one segment is a profile.
const APP_ROUTES = new Set([
  "about", "account", "accounts", "admin", "api", "auth", "bookmarks", "chats", "compose", "developers",
  "feedback", "general", "help-support", "hashtag", "invite", "jobs", "notifications", "offline", "postgres",
  "press", "privacy", "status", "terms", "home", ...DISCOVER_ROUTES,
]);

const decode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

export function sidebarContextFor(pathname: string | null | undefined): SidebarContext {
  const segments = (pathname ?? "").split("?")[0].split("/").filter(Boolean);
  const [first, second, third] = segments;
  if (!first || first === "home") return { kind: "home" };
  if (first === "hashtag" && second) return { kind: "hashtag", tag: decode(second).replace(/^#/, "") };
  if (DISCOVER_ROUTES.has(first)) return { kind: "discover" };
  if (APP_ROUTES.has(first)) return { kind: "other" };
  const username = decode(first).replace(/^@/, "");
  return second === "posts" && third ? { kind: "post", username } : { kind: "profile", username };
}
