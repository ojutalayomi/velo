import type { Collection, ObjectId } from "mongodb";

import { bucketNow, rankPosts } from "@/lib/feedRanking";
import type { MongoDBClient } from "@/lib/mongodb";

/**
 * The following feed, paged without scanning everything the viewer's follows ever posted.
 *
 * The old query unioned Posts and Posts_Shares, scored every post of every followed author, and
 * only then applied `$skip`. Its cost grew with the size of the collection. This reads a bounded
 * window instead:
 *
 *  1. Per source, the newest `window` posts by followed authors (index scan, newest first).
 *  2. Those are ranked with the same formula as before (`rankPosts`, in memory, a few hundred rows).
 *  3. Pages deeper than the window continue newest-first from where the window ended. By then the
 *     age decay has made the ranking close to chronological anyway.
 *
 * The API is unchanged (`skip` and `limit`), so clients need no change.
 */

export type FeedSource = "posts" | "shares";
export const FEED_SOURCES: readonly FeedSource[] = ["posts", "shares"];

/** How many of the newest posts per source are ranked together. */
export const RANKED_WINDOW = 200;
/** The home feed ranks everyone, so it takes a larger slice of the newest posts than the following feed. */
export const HOME_RANKED_WINDOW = 1000;
/** The newest-first mode is not used by the app; this keeps a hand-made deep `skip` cheap. */
export const MAX_LATEST_DEPTH = 2000;

export interface FeedCandidate {
  _id: ObjectId;
  src: FeedSource;
  UserId?: string;
  TimeOfPost?: string;
  NoOfLikes?: number | null;
  NoOfComment?: number | null;
  NoOfShares?: number | null;
  NoOfBookmarks?: number | null;
}

/** Newest-first posts of one source that are strictly older than `after` (all, when null). */
export type CandidateLoader = (
  src: FeedSource,
  after: FeedCandidate | null,
  limit: number
) => Promise<FeedCandidate[]>;

/** > 0 when `a` is newer than `b`: later time first, then higher _id (the order of the DB sort). */
export function compareNewer(a: FeedCandidate, b: FeedCandidate): number {
  const ta = a.TimeOfPost ?? "";
  const tb = b.TimeOfPost ?? "";
  if (ta !== tb) return ta < tb ? -1 : 1;
  const ia = String(a._id);
  const ib = String(b._id);
  return ia === ib ? 0 : ia < ib ? -1 : 1;
}

const newestFirst = (a: FeedCandidate, b: FeedCandidate) => compareNewer(b, a);

async function loadMerged(load: CandidateLoader, after: FeedCandidate | null, perSource: number) {
  const lists = await Promise.all(FEED_SOURCES.map((src) => load(src, after, perSource)));
  return lists.flat().sort(newestFirst);
}

export async function selectFollowingPage(opts: {
  load: CandidateLoader;
  skip: number;
  limit: number;
  /** Rank by engagement and age (the default feed); false is plain newest first. */
  ranked: boolean;
  /** Which ranking formula to use when `ranked`. */
  mode?: "following" | "forYou" | "hot" | "popular";
  /** Authors the viewer follows; modes with a follow boost (forYou) lift their posts. */
  followedIds?: ReadonlySet<string>;
  now?: number;
  window?: number;
}): Promise<{ items: FeedCandidate[]; hasMore: boolean }> {
  const { load, limit, ranked } = opts;
  const window = opts.window ?? RANKED_WINDOW;
  const skip = ranked ? opts.skip : Math.min(opts.skip, MAX_LATEST_DEPTH);
  const end = skip + limit;

  if (!ranked) {
    if (opts.skip > MAX_LATEST_DEPTH) return { items: [], hasMore: false };
    const merged = (await loadMerged(load, null, end + 1)).slice(skip, end + 1);
    return { items: merged.slice(0, limit), hasMore: merged.length > limit };
  }

  const lists = await Promise.all(FEED_SOURCES.map((src) => load(src, null, window + 1)));
  // A source with more than `window` rows is cut off; the window can only be trusted down to the
  // newest of those cut-off points, because below it another source may have unseen rows.
  let boundary: FeedCandidate | null = null;
  const trimmed = lists.map((list) => {
    if (list.length <= window) return list;
    const kept = list.slice(0, window);
    const last = kept[kept.length - 1];
    if (!boundary || compareNewer(last, boundary) > 0) boundary = last;
    return kept;
  });
  const cut = boundary as FeedCandidate | null;
  const inWindow = trimmed.flat().filter((c) => !cut || compareNewer(c, cut) >= 0);

  const ordered = rankPosts(inWindow, {
    mode: opts.mode ?? "following",
    now: bucketNow(opts.now),
    followedIds: opts.followedIds,
  });
  const items = ordered.slice(skip, end);
  if (end < ordered.length) return { items, hasMore: true };
  if (!cut) return { items, hasMore: false };

  // The window is used up and older posts exist: carry on newest first from where it stopped.
  const offset = Math.max(0, skip - ordered.length);
  const want = end - Math.max(skip, ordered.length);
  const older = (await loadMerged(load, cut, offset + want + 1)).slice(offset, offset + want + 1);
  return { items: [...items, ...older.slice(0, want)], hasMore: older.length > want };
}

const RANKING_FIELDS = {
  UserId: 1,
  TimeOfPost: 1,
  NoOfLikes: 1,
  NoOfComment: 1,
  NoOfShares: 1,
  NoOfBookmarks: 1,
} as const;

const collectionOf = (db: MongoDBClient, src: FeedSource) =>
  (src === "posts" ? db.posts() : db.postsShares()) as unknown as Collection<Record<string, unknown>>;

/** Strictly older than `after` in the (TimeOfPost, _id) newest-first order; a missing time is the oldest. */
function olderThan(after: FeedCandidate): Record<string, unknown> {
  const noTime = { TimeOfPost: { $not: { $type: "string" } } };
  if (after.TimeOfPost === undefined) return { ...noTime, _id: { $lt: after._id } };
  return {
    $or: [
      { TimeOfPost: { $lt: after.TimeOfPost } },
      { TimeOfPost: after.TimeOfPost, _id: { $lt: after._id } },
      noTime,
    ],
  };
}

/**
 * MongoDB only merges per-author index scans (so the sort and limit stop early) when the `$in` has
 * at most 200 values; beyond that it reads every post by those authors and sorts them in memory.
 * Follows are therefore queried in chunks of this size and the chunks merged here.
 */
export const AUTHORS_PER_QUERY = 150;
const QUERIES_AT_ONCE = 8;

async function inBatches<T, R>(items: T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(run))));
  }
  return out;
}

/** One query: ranking inputs only (a few small fields), newest first, strictly older than `after`. */
async function queryCandidates(
  db: MongoDBClient,
  src: FeedSource,
  base: Record<string, unknown>,
  after: FeedCandidate | null,
  limit: number
): Promise<FeedCandidate[]> {
  const filter = after ? { $and: [base, olderThan(after)] } : base;
  const rows = await collectionOf(db, src)
    .find(filter, { projection: RANKING_FIELDS })
    .sort({ TimeOfPost: -1, _id: -1 })
    .limit(limit)
    .toArray();
  return rows.map((row) => ({ ...row, src }) as unknown as FeedCandidate);
}

/** Candidates from everyone (no author list), for the explore feeds. `rest` is the whole filter. */
export function mongoOpenLoader(db: MongoDBClient, rest: Record<string, unknown>): CandidateLoader {
  return (src, after, limit) => queryCandidates(db, src, rest, after, limit);
}

/**
 * Candidates from a list of authors, using the author + time index. `rest` is every other
 * condition (hidden, readable...); the authors are passed apart so they can be chunked.
 */
export function mongoCandidateLoader(
  db: MongoDBClient,
  followedIds: string[],
  rest: Record<string, unknown>
): CandidateLoader {
  const chunks: string[][] = [];
  for (let i = 0; i < followedIds.length; i += AUTHORS_PER_QUERY) {
    chunks.push(followedIds.slice(i, i + AUTHORS_PER_QUERY));
  }
  return async (src, after, limit) => {
    const lists = await inBatches(chunks, QUERIES_AT_ONCE, (authors) =>
      queryCandidates(db, src, { UserId: { $in: authors }, ...rest }, after, limit)
    );
    return lists.length === 1 ? lists[0] : lists.flat().sort(newestFirst).slice(0, limit);
  };
}

/** The full documents of the chosen page, in page order. */
export async function hydrateFeedItems<T = Record<string, unknown>>(
  db: MongoDBClient,
  items: FeedCandidate[],
  /** Re-checked against the stored post, for lists built before it was hidden or restricted. */
  extra: Record<string, unknown> = {}
): Promise<T[]> {
  const byId = new Map<string, Record<string, unknown>>();
  await Promise.all(
    FEED_SOURCES.map(async (src) => {
      const ids = items.filter((item) => item.src === src).map((item) => item._id);
      if (ids.length === 0) return;
      const docs = await collectionOf(db, src).find({ _id: { $in: ids }, ...extra } as never).toArray();
      for (const doc of docs) byId.set(`${src}:${String(doc._id)}`, doc);
    })
  );
  return items
    .map((item) => byId.get(`${item.src}:${String(item._id)}`))
    .filter((doc): doc is Record<string, unknown> => !!doc) as unknown as T[];
}
