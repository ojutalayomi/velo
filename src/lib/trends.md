# Trends MVP

`GET /api/trends?limit=5` is public. `limit` must be a single decimal integer in
1..20; omitted means 5. Invalid limits return 400; non-GET methods return 405.

```json
{
  "data": [{ "tag": "velo", "postCount": 8, "authorCount": 4 }],
  "windowHours": 24,
  "generatedAt": "2026-11-02T12:00:00.000Z"
}
```

## Client imports

Import only from `@/lib/trends` (no server dependencies):

- `TrendsResponse`, `Trend`
- `TREND_CACHE_TTL_MS` = 300000
- `TREND_EDGE_MAX_AGE_SECONDS` = 60, `TREND_EDGE_STALE_SECONDS` = 60
- `TREND_WINDOW_HOURS` = 24
- `TREND_MAX_LIMIT` = 20
- `TREND_SIDEBAR_LIMIT` = 5
- `TREND_MIN_AUTHORS` = 3
- `extractHashtags`, `parseTrendLimit`, `TREND_HASHTAG_PATTERN`

Tags are lowercase ASCII, **without `#`**. Prefix `#` for display and use the
bare tag for the existing `/api/hashtag/[tag]` endpoint. Extraction matches the
renderer: `#\w+` (ASCII letters/digits/underscore), including embedded tokens;
e.g. `#café` contributes `caf`. Each post contributes at most once per tag.

## Ranking and storage

Only `Posts` with exact `Visibility: "everyone"` and `Type: "post"` qualify.
No shares/comments, joins, personalization, or raw analytics events are used.
Posts must have a non-whitespace string author ID. Author IDs are trimmed before
distinct counting. A tag needs at least three distinct authors, then sorts by
author count descending, post count descending, newest qualifying post descending,
and tag ascending (simple/binary collation). Only summary counts are returned.

The range is inclusive `[generatedAt - 24h, generatedAt]`; future posts are
excluded. `PostMaker.tsx` writes `TimeOfPost` using `new Date().toISOString()`;
the socket backend preserves that value (or supplies its own ISO string).
The aggregation intentionally compares these ISO strings to use the compound
`{ Visibility: 1, Type: 1, TimeOfPost: -1 }` index. Noncanonical legacy timestamp
formats need a separate migration, not an unindexed date conversion here.

Index setup is coalesced/cached per Mongo client/database and retries after
failure. The database principal needs permission to create this index. Both index
creation and aggregation have a 10-second MongoDB execution limit; the aggregate
hints the index. This does not change the shared client's connection timeout.

## Cache and privacy

All request limits slice a single full top-20 snapshot cached for five minutes
per process (not a distributed cache). Concurrent refreshes coalesce. TTL begins
when loading completes; `generatedAt` is the query's time cutoff, not response time.
A failed refresh returns 500, is not cached, and is retried by the next request;
expired snapshots are not served as fallback.

Errors and rejections (400, 405, 500) use `Cache-Control: no-store`. A successful
response uses `public, s-maxage=60, stale-while-revalidate=60`
(`TREND_EDGE_MAX_AGE_SECONDS`, `TREND_EDGE_STALE_SECONDS`). The response is the
same for everyone and has no personal data, so a shared cache such as the CDN may
reuse it; this stops every serverless instance from computing its own snapshot.
`s-maxage` applies to shared caches only: browsers get no freshness lifetime from it.
Clients may also reuse their own in-memory snapshot for `TREND_CACHE_TTL_MS`.
Visibility changes/deletions can remain reflected in aggregate counts until the
next refresh: at most one application TTL after snapshot completion, plus up to
`TREND_EDGE_MAX_AGE_SECONDS + TREND_EDGE_STALE_SECONDS` when served through a CDN.

While testing by hand, a new post can therefore take several minutes to appear.
Restart the dev server to clear the in-process snapshot (it lives on `globalThis`),
and expect the CDN window on top of that when testing a deployment.

Caption search (text and hashtag) now filters all three collections to public
posts before pagination. Hashtag queries accept only complete ASCII tag names
and cannot match longer tag prefixes. Search intentionally retains public shares
and comments; trends do not include them.

## User interface

`TrendingTopics` renders five entries in `RightSideBar` and up to twenty at
`/trending`. Explore links to the full page on desktop and mobile. Entries link
to the existing hashtag feed. Loading, empty, retry, and stale-on-error states
are explicit; no sample/fallback trends are fabricated.

`trendsClient.ts` shares the full response and concurrent request across mounts.
Its expiry uses `generatedAt`, so it does not add another five minutes to an
old server snapshot. Mounted views check freshness every minute and on focus or
visibility restoration; hidden documents do not poll the endpoint. Requests time
out after 15 seconds. This is in-memory SPA caching, not persistent storage.

Analytics v2 is shipped separately; see `postAnalytics.md`. Do not add analytics
boosts or migrate historical events into ranking until exposure coverage has
been reviewed against real traffic. Later steps are an offline comparison of
activity-only vs. qualified-interest rankings and time-bucket aggregation if
raw-event volume warrants it; neither is enabled automatically by this rollout.

## Validation

Backend unit tests live in `src/lib/__tests__/trends*.test.ts` and
`postSearch.test.ts`. In those, MongoDB is mocked: pipeline/index/query invariants
and cache and HTTP behavior are covered, but not what the aggregation actually
returns.

`trendsMongo.integration.test.ts` runs `loadTrendsSnapshot` against a real MongoDB.
It starts its own throwaway `mongod` on a random localhost port with a temp data
directory, so it never touches `.env.local` or any existing database. It covers the
eligibility rules (one control-checked case per exclusion), hashtag reading, the
three-author minimum, ranking order, the 20-tag cap and index use. It needs a
`mongod` binary on `PATH` (or `MONGOD_PATH`); without one it is reported as skipped,
and `REQUIRE_MONGOD=1` turns that into a failure.

```
NODE_ENV=test npx jest --forceExit src/lib/__tests__/trendsMongo.integration.test.ts
```

It runs against a local `mongod`, not a deployed cluster, so it does not replace a
check against production-sized data (index permissions, real timestamp formats).
To see what a real database would produce, run `npm run backfill:trends`: it prints
each hashtag's author count and the current snapshot. Beware that it writes to the
database in `.env.local`, and with `-- --seed` it inserts posts as the first
three users it finds.
