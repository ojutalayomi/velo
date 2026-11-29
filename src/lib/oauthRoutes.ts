/**
 * Which NextAuth requests start or finish a sign-in. `session`, `csrf` and `providers` are read-only
 * and polled by the client, so they stay out of the limit.
 */
const FLOW_SEGMENTS = new Set(["signin", "callback", "signout"]);

export function isOAuthFlowRequest(method: string, pathname: string): boolean {
  const segments = pathname.split("/").filter(Boolean); // ["api", "auth", ...]
  const action = segments[2];
  if (!action) return false;
  if (method === "POST") return action !== "_log";
  return FLOW_SEGMENTS.has(action);
}
