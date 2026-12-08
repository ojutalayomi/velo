import type { Db, Document, MongoClient } from "mongodb";

import { getHiddenTrendKeys, isTrendHidden } from "@/lib/hiddenTrends";
import { MongoDBClient } from "@/lib/mongodb";
import { createRefreshCache } from "@/lib/refreshCache";
import {
  type Baseline,
  BaselineBuilder,
  collectMentions,
  type Inference,
  inferenceOf,
  rankTrends,
  TREND_BASELINE_DAYS,
  type TrendPost,
} from "@/lib/trendRanking";
import { TREND_CACHE_TTL_MS, TREND_WINDOW_HOURS, type TrendsResponse } from "@/lib/trends";

export const TREND_QUERY_MAX_TIME_MS = 10_000;
export const TREND_INDEX_NAME = "trends_visibility_type_time";
/** Newest posts read for the last 24 hours. Past this, older posts in the window are ignored. */
export const TREND_SCAN_LIMIT = 20_000;
/** Newest posts read to learn what is normal. */
export const TREND_BASELINE_SCAN_LIMIT = 50_000;
/** Normal levels move slowly, so one server instance reads the past week at most hourly. */
export const TREND_BASELINE_TTL_MS = 60 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The list as computed, before admin-hidden terms are removed. Never sent to the public as is. */
export type TrendsSnapshot = TrendsResponse & { inference: Inference };

const indexPromises = new WeakMap<MongoClient, Map<string, Promise<void>>>();

/** Coalesce index setup per actual client/database, not per short-lived wrapper. */
export function ensureTrendIndexes(db: Db): Promise<void> {
  let databases = indexPromises.get(db.client);
  if (!databases) {
    databases = new Map();
    indexPromises.set(db.client, databases);
  }
  const existing = databases.get(db.databaseName);
  if (existing) return existing;
  const pending = Promise.resolve()
    .then(async () => {
      await db.collection("Posts").createIndex(
        { Visibility: 1, Type: 1, TimeOfPost: -1 },
        {
          name: TREND_INDEX_NAME,
          maxTimeMS: TREND_QUERY_MAX_TIME_MS,
          collation: { locale: "simple" },
        }
      );
    })
    .catch((error: unknown) => {
      databases.delete(db.databaseName);
      throw error;
    });
  databases.set(db.databaseName, pending);
  return pending;
}

/**
 * Posts that may take part in trends: public, original, published and not hidden by a moderator.
 * ISO strings are written by PostMaker; keep the indexed time range as strings.
 */
export function eligiblePostsFilter(range: { from: Date; to: Date; includeEnd?: boolean }): Document {
  return {
    Visibility: "everyone",
    scheduledFor: { $exists: false },
    hidden: { $ne: true },
    Type: "post",
    TimeOfPost: {
      $gte: range.from.toISOString(),
      [range.includeEnd ? "$lte" : "$lt"]: range.to.toISOString(),
    },
    UserId: { $type: "string" },
  };
}

/** Newest first, served by the compound index, and only the three fields trends read. */
function eligiblePosts(db: Db, filter: Document, limit: number) {
  return db.collection("Posts").find(filter, {
    projection: { _id: 0, UserId: 1, Caption: 1, TimeOfPost: 1 },
    sort: { TimeOfPost: -1 },
    limit,
    hint: TREND_INDEX_NAME,
    collation: { locale: "simple" },
    maxTimeMS: TREND_QUERY_MAX_TIME_MS,
  });
}

function toTrendPost(doc: Document): TrendPost {
  return {
    author: typeof doc.UserId === "string" ? doc.UserId.trim() : "",
    caption: doc.Caption,
    time: String(doc.TimeOfPost),
  };
}

/** What is normal: the week before the last 24 hours, counted day by day backwards. */
export async function loadBaseline(db: Db, windowStart: Date): Promise<Baseline> {
  const from = new Date(windowStart.getTime() - TREND_BASELINE_DAYS * DAY_MS);
  const builder = new BaselineBuilder();
  const cursor = eligiblePosts(
    db,
    eligiblePostsFilter({ from, to: windowStart }),
    TREND_BASELINE_SCAN_LIMIT
  );
  for await (const doc of cursor) {
    const at = Date.parse(String(doc.TimeOfPost));
    if (Number.isNaN(at)) continue;
    const day = Math.floor((windowStart.getTime() - at) / DAY_MS);
    builder.add({ ...toTrendPost(doc), day: Math.min(TREND_BASELINE_DAYS - 1, Math.max(0, day)) });
  }
  return builder.build();
}

async function getTrendsDb(): Promise<Db> {
  const wrapper = await new MongoDBClient().init();
  return wrapper.getDb();
}

const shared = globalThis as typeof globalThis & {
  __veloTrendsCache?: ReturnType<typeof createTrendsCache<TrendsSnapshot>>;
  __veloTrendBaseline?: ReturnType<typeof createRefreshCache<Baseline, Date>>;
};

/**
 * The history is read up to the start of the window of the snapshot that asks for it, so the two
 * meet exactly and never overlap: a burst that is happening now must not count as "normal". One
 * kept from an earlier snapshot ends at that snapshot's window start, which is earlier than this
 * one's, so it cannot overlap either.
 */
const sharedBaseline = () =>
  (shared.__veloTrendBaseline ??= createRefreshCache(
    async (windowStart: Date) => loadBaseline(await getTrendsDb(), windowStart),
    TREND_BASELINE_TTL_MS
  ));

/** Forget what is normal, so the next snapshot reads it again. For tests and scripts. */
export const resetTrendBaseline = () => sharedBaseline().reset();

/**
 * Without a baseline plain-text topics are switched off and hashtags still trend. A failure to
 * read it must not take trends down, and a failed read is not kept: the next snapshot retries.
 */
async function baselineOrNull(windowStart: Date): Promise<Baseline | null> {
  try {
    return await sharedBaseline()(windowStart);
  } catch (error) {
    console.error("Trends baseline unavailable; showing hashtags only:", error);
    return null;
  }
}

export async function loadTrendsSnapshot(): Promise<TrendsSnapshot> {
  const db = await getTrendsDb();
  await ensureTrendIndexes(db);
  const now = new Date();
  const start = new Date(now.getTime() - TREND_WINDOW_HOURS * HOUR_MS);
  const [docs, baseline] = await Promise.all([
    eligiblePosts(
      db,
      eligiblePostsFilter({ from: start, to: now, includeEnd: true }),
      TREND_SCAN_LIMIT
    ).toArray(),
    baselineOrNull(start),
  ]);
  if (docs.length >= TREND_SCAN_LIMIT) {
    console.warn(`Trends read only the newest ${TREND_SCAN_LIMIT} posts of the last 24 hours.`);
  }
  const data = rankTrends(collectMentions(docs.map(toTrendPost)), baseline);
  return {
    data,
    windowHours: TREND_WINDOW_HOURS,
    generatedAt: now.toISOString(),
    inference: inferenceOf(baseline),
  };
}

/** A failed refresh is never cached; the next request retries without serving stale data. */
export function createTrendsCache<T>(load: () => Promise<T>, clock: () => number = Date.now) {
  return createRefreshCache(load, TREND_CACHE_TTL_MS, clock);
}

// Shared by all callers in this process, including development module reloads.
export const getTrendsSnapshot = (shared.__veloTrendsCache ??=
  createTrendsCache(loadTrendsSnapshot));

/**
 * The list the public sees: the cached snapshot without anything an admin has hidden. Hiding is
 * applied here, after the cache, so it takes effect within seconds rather than at the next refresh.
 */
export async function getPublicTrends(): Promise<TrendsResponse> {
  const [snapshot, hidden] = await Promise.all([getTrendsSnapshot(), getHiddenTrendKeys()]);
  return {
    data: snapshot.data.filter((trend) => !isTrendHidden(trend, hidden)),
    windowHours: snapshot.windowHours,
    generatedAt: snapshot.generatedAt,
  };
}
