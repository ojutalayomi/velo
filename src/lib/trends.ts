/** Client-safe trends contract. Keep database and other server imports out of this module. */
export const TREND_WINDOW_HOURS = 24;
export const TREND_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * How long a shared HTTP cache (the CDN) may reuse a successful trends response, and keep serving
 * it while it fetches a new one. Without this every serverless instance computes the snapshot
 * itself. The response is the same for everyone and carries no personal data. A trend can
 * therefore be at most TREND_CACHE_TTL_MS + both of these old, which is fine for a list that
 * covers a 24 hour window.
 */
export const TREND_EDGE_MAX_AGE_SECONDS = 60;
export const TREND_EDGE_STALE_SECONDS = 60;
export const TREND_MAX_LIMIT = 20;
export const TREND_SIDEBAR_LIMIT = 5;
/** People needed for a hashtag. Using one is an explicit choice to join a conversation. */
export const TREND_MIN_AUTHORS = 3;
/**
 * People needed for a topic found in plain text. Nobody chose to publicise it the way a # does,
 * so it needs more people before it appears in a public list.
 */
export const TREND_TOPIC_MIN_AUTHORS = 5;
export const TREND_HASHTAG_PATTERN = "#([A-Za-z0-9_]+)";

/**
 * A `hashtag` is a #tag people used. A `topic` is a word or two-word phrase that people wrote in
 * plain text, so trends do not depend on anyone using hashtags.
 */
export type TrendKind = "hashtag" | "topic";

export type Trend = {
  /**
   * For a hashtag: the lowercase ASCII tag, without the leading #.
   * For a topic: the phrase as people wrote it, e.g. "fuel price" (one or two words).
   */
  tag: string;
  /** Absent means a hashtag: responses and saved lists from before topics existed have no kind. */
  kind?: TrendKind;
  postCount: number;
  authorCount: number;
};

export type TrendsResponse = {
  data: Trend[];
  windowHours: typeof TREND_WINDOW_HOURS;
  generatedAt: string;
};

export const trendKind = (trend: Pick<Trend, "kind">): TrendKind => trend.kind ?? "hashtag";

/** What to show: `#velo` for a hashtag, the phrase itself for a topic. */
export function trendLabel(trend: Pick<Trend, "tag" | "kind">): string {
  return trendKind(trend) === "hashtag" ? `#${trend.tag}` : trend.tag;
}

/** Hashtags open the hashtag feed. A topic has no feed of its own, so it opens a text search. */
export function trendHref(trend: Pick<Trend, "tag" | "kind">): string {
  const term = encodeURIComponent(trend.tag);
  return trendKind(trend) === "hashtag" ? `/hashtag/${term}` : `/search?q=${term}`;
}

/** Match the renderer's #\w+ tokens, including tokens embedded in other text. */
export function extractHashtags(caption: unknown): string[] {
  if (typeof caption !== "string") return [];
  return [
    ...new Set(
      Array.from(caption.matchAll(new RegExp(TREND_HASHTAG_PATTERN, "g")), (match) =>
        match[1].toLowerCase()
      )
    ),
  ];
}

/** Undefined means the sidebar default; malformed/repeated query values fail closed. */
export function parseTrendLimit(value: string | string[] | undefined): number | null {
  if (value === undefined) return TREND_SIDEBAR_LIMIT;
  if (typeof value !== "string" || !value || /[^0-9]/.test(value)) return null;
  const limit = Number(value);
  return Number.isSafeInteger(limit) && limit >= 1 && limit <= TREND_MAX_LIMIT ? limit : null;
}
