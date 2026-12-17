/**
 * Recent searches in the chat list, kept on this device and per account (a shared device must not
 * show one person's searches to the next). Text only; nothing is sent anywhere.
 */
export const MAX_RECENT_SEARCHES = 8;

export const recentSearchesKey = (userId: string) => `velo:chat-recent-searches:${userId}`;

export function parseRecentSearches(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

/** The new list: the query first, any earlier copy (ignoring case) removed, capped. */
export function withRecentSearch(list: string[], query: string): string[] {
  const q = query.replace(/\s+/g, " ").trim();
  if (!q) return list;
  return [q, ...list.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(0, MAX_RECENT_SEARCHES);
}

export function readRecentSearches(userId: string): string[] {
  if (!userId) return [];
  try {
    return parseRecentSearches(localStorage.getItem(recentSearchesKey(userId)));
  } catch {
    return [];
  }
}

export function writeRecentSearches(userId: string, list: string[]): void {
  if (!userId) return;
  try {
    if (list.length === 0) localStorage.removeItem(recentSearchesKey(userId));
    else localStorage.setItem(recentSearchesKey(userId), JSON.stringify(list.slice(0, MAX_RECENT_SEARCHES)));
  } catch {
    // Storage blocked: recents just aren't kept.
  }
}
