import { bucketNow, rankPosts } from "@/lib/feedRanking";
import { IMAGE_URL_PATTERN } from "@/lib/mediaType";
import {
  type FeedCandidate,
  FEED_SOURCES,
  mongoOpenLoader,
} from "@/lib/followingFeed";
import type { MongoDBClient } from "@/lib/mongodb";
import { readableFilter } from "@/lib/postVisibility";
import { createTtlCache } from "@/lib/ttlCache";

export { createTtlCache };

/**
 * Explore without scanning every post.
 *
 *  - Newest first (all, photos, videos): paged straight off the time index, newest first.
 *  - Hot and popular rank by engagement, which no index can order, so they rank a bounded set of
 *    the newest media posts. The same ranked list is shared by every viewer for a couple of
 *    minutes, so a busy explore page costs one pair of small queries per interval, not per request.
 *
 * The shared list is built from public posts only. What differs per viewer (blocked and muted
 * authors) is removed afterwards, and each page is re-read from the database with the viewer's
 * readable filter, so a post hidden after the list was built never reaches them.
 */

export type RankedExploreMode = "hot" | "popular";

/** Newest media posts per source that are ranked together. Popular reaches back further than hot. */
export const RANKED_WINDOWS: Record<RankedExploreMode, number> = { hot: 300, popular: 5000 };
export const RANKED_LIST_TTL_MS = 2 * 60 * 1000;

/** Posts with media, published and public (friends-only and private posts never enter the shared list). */
export const PUBLIC_MEDIA_FILTER = {
  "Image.0": { $exists: true },
  hidden: { $ne: true },
  ...readableFilter(undefined, []),
} as const;

/** Ranks the newest `window` posts of each source, best first. */
export async function buildRankedList(
  db: MongoDBClient,
  mode: RankedExploreMode,
  now: number = Date.now()
): Promise<FeedCandidate[]> {
  const load = mongoOpenLoader(db, PUBLIC_MEDIA_FILTER as unknown as Record<string, unknown>);
  const lists = await Promise.all(FEED_SOURCES.map((src) => load(src, null, RANKED_WINDOWS[mode])));
  return rankPosts(lists.flat(), { mode, now: bucketNow(now) });
}

const rankedLists = createTtlCache<FeedCandidate[]>(RANKED_LIST_TTL_MS);

export const getRankedList = (db: MongoDBClient, mode: RankedExploreMode) =>
  rankedLists(mode, () => buildRankedList(db, mode));

/** One page of a ranked list for a viewer who has blocked or muted `hiddenIds`. */
export function pickRankedPage(
  list: readonly FeedCandidate[],
  hiddenIds: readonly string[],
  skip: number,
  limit: number
): { items: FeedCandidate[]; hasMore: boolean } {
  const hidden = new Set(hiddenIds);
  const visible = hidden.size ? list.filter((c) => !c.UserId || !hidden.has(c.UserId)) : list;
  const page = visible.slice(skip, skip + limit + 1);
  return { items: page.slice(0, limit), hasMore: page.length > limit };
}

/**
 * Posts made before `MediaKind` existed carry none, so until `backfill:media-kind` has run the
 * photos and videos tabs also test the first link of those posts the old way. Once the backfill
 * is done and checked, set this to false: the tabs then read only the indexed field.
 */
export const INCLUDE_UNTAGGED_MEDIA = false;

/** The extra condition for the photos and videos tabs; nothing for "all". */
export function mediaKindClause(filter: "all" | "photos" | "videos"): Record<string, unknown> {
  if (filter === "all") return {};
  const kind = filter === "photos" ? "image" : "video";
  const tagged = { MediaKind: kind };
  if (!INCLUDE_UNTAGGED_MEDIA) return tagged;
  const firstLink =
    filter === "photos"
      ? { $exists: true, $regex: IMAGE_URL_PATTERN, $options: "i" }
      : { $exists: true, $not: new RegExp(IMAGE_URL_PATTERN, "i") };
  return { $or: [tagged, { MediaKind: { $exists: false }, "Image.0": firstLink }] };
}
