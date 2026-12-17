/**
 * Pure text helpers for search: used by the message search API (to build a safe pattern) and by
 * the search screen (to cut a snippet around the match and mark it).
 */

export const MIN_SEARCH_LENGTH = 2;
export const MAX_SEARCH_LENGTH = 100;

export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The query as it will be searched: trimmed, inner whitespace collapsed. Null when unusable. */
export function normalizeSearchQuery(raw: unknown): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string") return null;
  const q = value.replace(/\s+/g, " ").trim();
  if (q.length < MIN_SEARCH_LENGTH || q.length > MAX_SEARCH_LENGTH) return null;
  return q;
}

export type TextPart = { text: string; match: boolean };

/** Splits the text into plain and matching parts (case-insensitive). No query gives one plain part. */
export function splitHighlight(text: string, query: string): TextPart[] {
  const q = query.trim();
  if (!q || !text) return text ? [{ text, match: false }] : [];
  const pattern = new RegExp(escapeRegex(q), "gi");
  const parts: TextPart[] = [];
  let last = 0;
  for (const found of text.matchAll(pattern)) {
    const at = found.index ?? 0;
    if (found[0].length === 0) continue;
    if (at > last) parts.push({ text: text.slice(last, at), match: false });
    parts.push({ text: found[0], match: true });
    last = at + found[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), match: false });
  return parts;
}

/**
 * A single line around the first match, with an ellipsis where text was cut, so the match is
 * visible in a row that shows one or two lines. Line breaks become spaces.
 */
export function snippetAround(text: string, query: string, radius = 50): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const q = query.trim();
  const at = q ? flat.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (at < 0 || flat.length <= radius * 2 + q.length) return flat.length > radius * 4 ? flat.slice(0, radius * 4) + "…" : flat;
  const start = Math.max(0, at - radius);
  const end = Math.min(flat.length, at + q.length + radius);
  return (start > 0 ? "…" : "") + flat.slice(start, end) + (end < flat.length ? "…" : "");
}
