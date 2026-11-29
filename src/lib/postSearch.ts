import type { Collection, ObjectId } from "mongodb";

import { compareNewer } from "@/lib/followingFeed";
import type { MongoDBClient } from "@/lib/mongodb";
import { withAuthors } from "@/lib/postAuthors";
import { createTtlCache } from "@/lib/ttlCache";
import type { ClientPostSchema, PostSchema } from "@/lib/types/type";

/** Escape user input for safe use inside a MongoDB `$regex` pattern. */
export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type CaptionSearchKind = "hashtag" | "text";

/**
 * Build a case-insensitive regex for caption search.
 * - `hashtag`: match a complete ASCII #\w+ token, never a tag prefix.
 * - `text`: substring match (escaped).
 */
export function buildCaptionRegex(kind: CaptionSearchKind, raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (kind === "hashtag") {
    if (!/^[A-Za-z0-9_]+$/.test(trimmed)) return null;
    return `#${escapeRegex(trimmed)}(?![A-Za-z0-9_])`;
  }
  return escapeRegex(trimmed);
}

/**
 * Caption search without scanning the whole database.
 *
 * A substring search over captions cannot use an index, so the cost is bounded instead:
 *  - Only the newest SEARCH_SCAN_PER_SOURCE public posts, shares and replies are searched (an
 *    index-ordered scan that stops there), and at most SEARCH_MAX_MATCHES matches are kept.
 *  - The matches for a term are shared by every viewer for SEARCH_CACHE_MS, so a busy hashtag
 *    costs one scan a minute, not one per request. They are public posts only; what differs per
 *    viewer (blocked and muted authors) is removed afterwards.
 *  - Each page is re-read from the database with the public filter, so a post that was hidden or
 *    deleted after the matches were found is dropped.
 */
export const SEARCH_SCAN_PER_SOURCE = 20_000;
export const SEARCH_MAX_MATCHES = 300;
export const SEARCH_CACHE_MS = 60_000;
const SEARCH_CACHE_ENTRIES = 200;
const SEARCH_MAX_TIME_MS = 5_000;

type SearchSource = "posts" | "shares" | "comments";
interface SearchHit {
  _id: ObjectId;
  src: SearchSource;
  UserId?: string;
  TimeOfPost?: string;
}

const SEARCH_SOURCES: readonly SearchSource[] = ["posts", "shares", "comments"];

/** What every searchable post must satisfy: public, published and not hidden. */
export const PUBLIC_POST_FILTER = {
  Visibility: "everyone",
  scheduledFor: { $exists: false },
  hidden: { $ne: true },
} as const;

const collectionOf = (db: MongoDBClient, src: SearchSource) =>
  (src === "posts" ? db.posts() : src === "shares" ? db.postsShares() : db.postsComments()) as unknown as Collection<
    Record<string, unknown>
  >;

export function captionSearchPipeline(pattern: string): Record<string, unknown>[] {
  return [
    { $match: PUBLIC_POST_FILTER },
    { $sort: { TimeOfPost: -1, _id: -1 } },
    { $limit: SEARCH_SCAN_PER_SOURCE },
    { $match: { Caption: { $regex: pattern, $options: "i" } } },
    { $limit: SEARCH_MAX_MATCHES },
    { $project: { UserId: 1, TimeOfPost: 1 } },
  ];
}

async function findMatches(db: MongoDBClient, pattern: string): Promise<SearchHit[]> {
  const lists = await Promise.all(
    SEARCH_SOURCES.map(async (src) => {
      const rows = await collectionOf(db, src)
        .aggregate(captionSearchPipeline(pattern), { maxTimeMS: SEARCH_MAX_TIME_MS })
        .toArray();
      return rows.map((row) => ({ ...row, src }) as unknown as SearchHit);
    })
  );
  return lists
    .flat()
    .sort((a, b) => compareNewer(b as never, a as never))
    .slice(0, SEARCH_MAX_MATCHES);
}

const matchCache = createTtlCache<SearchHit[]>(SEARCH_CACHE_MS, Date.now, SEARCH_CACHE_ENTRIES);

export async function fetchPostsByCaptionMatch(
  db: MongoDBClient,
  opts: {
    kind: CaptionSearchKind;
    term: string;
    skip: number;
    limit: number;
    /** Authors the viewer blocked or muted. */
    excludeAuthorIds?: string[];
  }
): Promise<{ posts: ClientPostSchema[]; hasMore: boolean }> {
  const pattern = buildCaptionRegex(opts.kind, opts.term);
  if (!pattern) {
    return { posts: [], hasMore: false };
  }

  const hits = await matchCache(`${opts.kind}:${pattern.toLowerCase()}`, () => findMatches(db, pattern));
  const hidden = new Set(opts.excludeAuthorIds ?? []);
  const visible = hidden.size ? hits.filter((hit) => !hit.UserId || !hidden.has(hit.UserId)) : hits;
  const page = visible.slice(opts.skip, opts.skip + opts.limit + 1);
  const chosen = page.slice(0, opts.limit);

  const docs = new Map<string, Record<string, unknown>>();
  await Promise.all(
    SEARCH_SOURCES.map(async (src) => {
      const ids = chosen.filter((hit) => hit.src === src).map((hit) => hit._id);
      if (ids.length === 0) return;
      const found = await collectionOf(db, src)
        .find({ _id: { $in: ids }, ...PUBLIC_POST_FILTER } as never)
        .toArray();
      for (const doc of found) docs.set(`${src}:${String(doc._id)}`, doc);
    })
  );
  const batch = chosen
    .map((hit) => docs.get(`${hit.src}:${String(hit._id)}`))
    .filter((doc): doc is Record<string, unknown> => !!doc);
  const posts = await withAuthors(db, batch as unknown as PostSchema[]);

  return { posts, hasMore: page.length > opts.limit };
}
