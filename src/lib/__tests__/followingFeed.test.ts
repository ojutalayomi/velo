/** @jest-environment node */
import { ObjectId } from "mongodb";

import { rankPosts, bucketNow } from "@/lib/feedRanking";
import {
  compareNewer,
  type CandidateLoader,
  type FeedCandidate,
  type FeedSource,
  hydrateFeedItems,
  mongoCandidateLoader,
  selectFollowingPage,
} from "@/lib/followingFeed";

const NOW = Date.parse("2026-06-01T12:00:00.000Z");
const hex = (n: number) => new ObjectId(n.toString(16).padStart(24, "0"));

/** A deterministic pile of posts and shares, some sharing a timestamp. */
function makeData(count: number): Record<FeedSource, FeedCandidate[]> {
  const data: Record<FeedSource, FeedCandidate[]> = { posts: [], shares: [] };
  for (let i = 0; i < count; i++) {
    const src: FeedSource = i % 3 === 0 ? "shares" : "posts";
    data[src].push({
      _id: hex(i + 1),
      src,
      UserId: `u${i % 7}`,
      // every 5th post shares a timestamp with its neighbour, to exercise the _id tie-break
      TimeOfPost: new Date(NOW - Math.floor(i / 5) * 3_600_000 * 2 - (i % 5) * 60_000 * 0).toISOString(),
      NoOfLikes: (i * 7) % 11,
      NoOfComment: (i * 3) % 5,
      NoOfShares: i % 4,
      NoOfBookmarks: i % 2,
    });
  }
  return data;
}

const loaderFor = (data: Record<FeedSource, FeedCandidate[]>) => {
  const calls: { src: FeedSource; limit: number; after: boolean }[] = [];
  const load: CandidateLoader = async (src, after, limit) => {
    calls.push({ src, limit, after: !!after });
    return data[src]
      .filter((c) => !after || compareNewer(after, c) > 0)
      .sort((a, b) => compareNewer(b, a))
      .slice(0, limit);
  };
  return { load, calls };
};

async function allPages(load: CandidateLoader, ranked: boolean, window: number, limit: number) {
  const ids: string[] = [];
  for (let skip = 0; ; skip += limit) {
    const page = await selectFollowingPage({ load, skip, limit, ranked, now: NOW, window });
    ids.push(...page.items.map((i) => String(i._id)));
    if (!page.hasMore) return ids;
    if (skip > 5000) throw new Error("never ends");
  }
}

const data = makeData(97);
const everything = [...data.posts, ...data.shares];
const rankedAll = rankPosts(everything, { mode: "following", now: bucketNow(NOW) }).map((p) => String(p._id));
const chronological = [...everything].sort((a, b) => compareNewer(b, a)).map((p) => String(p._id));

it("matches the full ranking exactly when everything fits in the window", async () => {
  const { load } = loaderFor(data);
  expect(await allPages(load, true, 500, 10)).toEqual(rankedAll);
});

it("ranks the window, then carries on newest first, and never repeats or skips a post", async () => {
  const { load } = loaderFor(data);
  const window = 15;
  const ids = await allPages(load, true, window, 10);

  expect(new Set(ids).size).toBe(ids.length);
  expect([...ids].sort()).toEqual([...rankedAll].sort());

  // Reference: rank everything at or after the boundary, then the rest newest first.
  const cutoffs = (["posts", "shares"] as const)
    .map((src) => [...data[src]].sort((x, y) => compareNewer(y, x)))
    .filter((list) => list.length > window)
    .map((list) => list[window - 1]);
  const boundary = cutoffs.reduce((a, b) => (compareNewer(a, b) > 0 ? a : b));
  const windowSet = everything.filter((c) => compareNewer(c, boundary) >= 0);
  const expectedHead = rankPosts(windowSet, { mode: "following", now: bucketNow(NOW) }).map((p) => String(p._id));
  const expectedTail = chronological.filter((id) => !expectedHead.includes(id));
  expect(ids).toEqual([...expectedHead, ...expectedTail]);
});

it("serves the same posts whatever the page size", async () => {
  const { load } = loaderFor(data);
  const a = await allPages(load, true, 20, 7);
  const b = await allPages(load, true, 20, 40);
  expect(a).toEqual(b);
});

it("is chronological after the window", async () => {
  const { load } = loaderFor(data);
  const window = 12;
  const ids = await allPages(load, true, window, 8);
  // the tail past the ranked part must be strictly newest-first
  const tail = ids.slice(-40);
  const positions = tail.map((id) => chronological.indexOf(id));
  expect(positions).toEqual([...positions].sort((x, y) => x - y));
});

it("pages newest first without a ranking when asked", async () => {
  const { load } = loaderFor(data);
  expect(await allPages(load, false, 20, 9)).toEqual(chronological);
});

it("reports hasMore exactly at the end of the window and at the end of the data", async () => {
  const small = makeData(30);
  const { load } = loaderFor(small);
  const last = await selectFollowingPage({ load, skip: 20, limit: 10, ranked: true, now: NOW, window: 10 });
  expect(last.items).toHaveLength(10);
  expect(last.hasMore).toBe(false);
  const beyond = await selectFollowingPage({ load, skip: 30, limit: 10, ranked: true, now: NOW, window: 10 });
  expect(beyond).toEqual({ items: [], hasMore: false });
});

it("reads a bounded number of rows however many posts exist", async () => {
  const big = makeData(5000);
  const { load, calls } = loaderFor(big);
  const page = await selectFollowingPage({ load, skip: 0, limit: 40, ranked: true, now: NOW, window: 200 });
  expect(page.items).toHaveLength(40);
  expect(page.hasMore).toBe(true);
  expect(calls.every((c) => c.limit === 201)).toBe(true);
  expect(calls).toHaveLength(2);
});

it("uses one older-than query per source for a page past the window", async () => {
  const big = makeData(5000);
  const { load, calls } = loaderFor(big);
  await selectFollowingPage({ load, skip: 500, limit: 40, ranked: true, now: NOW, window: 200 });
  const older = calls.filter((c) => c.after);
  expect(older).toHaveLength(2);
  expect(older.every((c) => c.limit <= 500 + 40 + 1)).toBe(true);
});

describe("home feed ranking", () => {
  const mk = (i: number, hoursAgo: number, UserId: string): FeedCandidate => ({
    _id: hex(i),
    src: "posts",
    UserId,
    TimeOfPost: new Date(NOW - hoursAgo * 3_600_000).toISOString(),
    NoOfLikes: 0,
  });
  const fresh = mk(1, 5, "stranger");
  const followed = mk(2, 6, "friend");
  const load: CandidateLoader = async (src) => (src === "posts" ? [fresh, followed] : []);

  it("lifts posts by people the viewer follows", async () => {
    const boosted = await selectFollowingPage({ load, skip: 0, limit: 10, ranked: true, mode: "forYou", followedIds: new Set(["friend"]), now: NOW });
    expect(boosted.items.map((p) => p.UserId)).toEqual(["friend", "stranger"]);
    const plain = await selectFollowingPage({ load, skip: 0, limit: 10, ranked: true, mode: "forYou", followedIds: new Set(), now: NOW });
    expect(plain.items.map((p) => p.UserId)).toEqual(["stranger", "friend"]);
  });
});

describe("mongo loader", () => {
  const recorder = (rows: Record<string, unknown>[]) => {
    const seen: { filter: unknown; sort: unknown; limit: number; projection: unknown }[] = [];
    const col = {
      find: (filter: unknown, options: { projection: unknown }) => {
        const entry = { filter, sort: undefined as unknown, limit: 0, projection: options.projection };
        seen.push(entry);
        const cursor = {
          sort: (s: unknown) => ((entry.sort = s), cursor),
          limit: (n: number) => ((entry.limit = n), cursor),
          toArray: async () => rows,
        };
        return cursor;
      },
    };
    return { seen, db: { posts: () => col, postsShares: () => col } as never };
  };

  it("asks for newest first with only the ranking fields", async () => {
    const { seen, db } = recorder([{ _id: hex(1), UserId: "a", TimeOfPost: "t" }]);
    const load = mongoCandidateLoader(db, ["a"], { hidden: { $ne: true } });
    const rows = await load("shares", null, 201);
    expect(seen[0]).toMatchObject({ filter: { UserId: { $in: ["a"] }, hidden: { $ne: true } }, sort: { TimeOfPost: -1, _id: -1 }, limit: 201 });
    expect(Object.keys(seen[0].projection as object)).toEqual(["UserId", "TimeOfPost", "NoOfLikes", "NoOfComment", "NoOfShares", "NoOfBookmarks"]);
    expect(rows[0].src).toBe("shares");
  });

  it("continues strictly after a (time, id) point", async () => {
    const { seen, db } = recorder([]);
    const after = { _id: hex(9), src: "posts", TimeOfPost: "2026-01-01T00:00:00.000Z" } as FeedCandidate;
    await mongoCandidateLoader(db, ["a"], { a: 1 })("posts", after, 5);
    expect(seen[0].filter).toEqual({
      $and: [
        { UserId: { $in: ["a"] }, a: 1 },
        {
          $or: [
            { TimeOfPost: { $lt: "2026-01-01T00:00:00.000Z" } },
            { TimeOfPost: "2026-01-01T00:00:00.000Z", _id: { $lt: after._id } },
            { TimeOfPost: { $not: { $type: "string" } } },
          ],
        },
      ],
    });
  });

  it("queries follows in chunks the planner can merge, and merges the chunks newest first", async () => {
    const queries: { authors: number; limit: number }[] = [];
    const rowsBy = (authors: string[]) =>
      authors.map((a, i) => ({ _id: hex(1000 + Number(a.slice(1))), UserId: a, TimeOfPost: `2026-01-01T00:${String(i % 60).padStart(2, "0")}:00.000Z` }));
    const col = {
      find: (f: { UserId: { $in: string[] } }) => {
        const authors = f.UserId.$in;
        const rows = rowsBy(authors).sort((x, y) => (x.TimeOfPost < y.TimeOfPost ? 1 : -1));
        let limit = 0;
        const cursor = {
          sort: () => cursor,
          limit: (n: number) => ((limit = n), queries.push({ authors: authors.length, limit }), cursor),
          toArray: async () => rows.slice(0, limit),
        };
        return cursor;
      },
    };
    const db = { posts: () => col, postsShares: () => col } as never;
    const follows = Array.from({ length: 400 }, (_, i) => `u${i}`);
    const out = await mongoCandidateLoader(db, follows, {})("posts", null, 5);
    expect(queries.map((q) => q.authors)).toEqual([150, 150, 100]);
    expect(out).toHaveLength(5);
    const times = out.map((r) => r.TimeOfPost ?? "");
    expect(times).toEqual([...times].sort().reverse());
  });

  it("hydrates the chosen page in page order from the right collections", async () => {
    const docs = {
      posts: [{ _id: hex(1), Caption: "p1" }, { _id: hex(2), Caption: "p2" }],
      shares: [{ _id: hex(3), Caption: "s3" }],
    };
    const col = (src: "posts" | "shares") => ({
      find: (f: { _id: { $in: ObjectId[] } }) => ({
        toArray: async () => docs[src].filter((d) => f._id.$in.some((id) => String(id) === String(d._id))),
      }),
    });
    const db = { posts: () => col("posts"), postsShares: () => col("shares") } as never;
    const out = await hydrateFeedItems<{ Caption: string }>(db, [
      { _id: hex(3), src: "shares" },
      { _id: hex(2), src: "posts" },
      { _id: hex(1), src: "posts" },
    ]);
    expect(out.map((d) => d.Caption)).toEqual(["s3", "p2", "p1"]);
  });
});
