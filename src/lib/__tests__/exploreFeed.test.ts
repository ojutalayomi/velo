/** @jest-environment node */
import { ObjectId } from "mongodb";

import { bucketNow, rankPosts } from "@/lib/feedRanking";
import {
  buildRankedList,
  createTtlCache,
  PUBLIC_MEDIA_FILTER,
  pickRankedPage,
  RANKED_WINDOWS,
} from "@/lib/exploreFeed";
import type { FeedCandidate } from "@/lib/followingFeed";

const NOW = Date.parse("2026-06-01T12:00:00.000Z");
const hex = (n: number) => new ObjectId(n.toString(16).padStart(24, "0"));
const post = (i: number, over: Partial<FeedCandidate> = {}): FeedCandidate => ({
  _id: hex(i + 1),
  src: i % 2 ? "shares" : "posts",
  UserId: `u${i % 5}`,
  TimeOfPost: new Date(NOW - i * 20 * 60_000).toISOString(),
  NoOfLikes: (i * 13) % 17,
  NoOfComment: i % 4,
  NoOfShares: i % 3,
  NoOfBookmarks: i % 2,
  ...over,
});

describe("createTtlCache", () => {
  it("loads once per key within the lifetime and again after it", async () => {
    let t = 0;
    const cache = createTtlCache<number>(1000, () => t);
    const load = jest.fn(async () => 7);
    await cache("a", load);
    await cache("a", load);
    expect(load).toHaveBeenCalledTimes(1);
    await cache("b", load);
    expect(load).toHaveBeenCalledTimes(2);
    t = 1001;
    await cache("a", load);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("shares one load between concurrent callers", async () => {
    const cache = createTtlCache<number>(1000, () => 0);
    let release!: () => void;
    const load = jest.fn(() => new Promise<number>((resolve) => (release = () => resolve(1))));
    const both = Promise.all([cache("a", load), cache("a", load)]);
    await new Promise((resolve) => setImmediate(resolve));
    release();
    expect(await both).toEqual([1, 1]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("does not keep a failed load", async () => {
    const cache = createTtlCache<number>(1000, () => 0);
    await expect(cache("a", async () => Promise.reject(new Error("db down")))).rejects.toThrow("db down");
    expect(await cache("a", async () => 5)).toBe(5);
  });
});

describe("createTtlCache size limit", () => {
  it("holds at most maxEntries keys, dropping the oldest", async () => {
    const cache = createTtlCache<number>(1000, () => 0, 2);
    const load = jest.fn(async () => 1);
    await cache("a", load);
    await cache("b", load);
    await cache("c", load); // pushes "a" out
    expect(load).toHaveBeenCalledTimes(3);
    await cache("b", load);
    await cache("c", load);
    expect(load).toHaveBeenCalledTimes(3);
    await cache("a", load);
    expect(load).toHaveBeenCalledTimes(4);
  });
});

describe("pickRankedPage", () => {
  const list = Array.from({ length: 30 }, (_, i) => post(i));

  it("pages the list and says whether more follows", () => {
    expect(pickRankedPage(list, [], 0, 10)).toMatchObject({ hasMore: true });
    expect(pickRankedPage(list, [], 0, 10).items.map((p) => p._id)).toEqual(list.slice(0, 10).map((p) => p._id));
    const last = pickRankedPage(list, [], 20, 10);
    expect(last.items).toHaveLength(10);
    expect(last.hasMore).toBe(false);
    expect(pickRankedPage(list, [], 30, 10)).toEqual({ items: [], hasMore: false });
  });

  it("drops blocked and muted authors before paging, so pages stay full", () => {
    const page = pickRankedPage(list, ["u0", "u1"], 0, 10);
    expect(page.items).toHaveLength(10);
    expect(page.items.every((p) => p.UserId !== "u0" && p.UserId !== "u1")).toBe(true);
    const all = pickRankedPage(list, ["u0", "u1"], 0, 100).items;
    expect(all).toHaveLength(list.filter((p) => !["u0", "u1"].includes(p.UserId!)).length);
  });
});

describe("buildRankedList", () => {
  const rows = Array.from({ length: 40 }, (_, i) => post(i));
  const makeDb = () => {
    const seen: { filter: unknown; limit: number }[] = [];
    const col = (src: "posts" | "shares") => ({
      find: (filter: unknown) => {
        const entry = { filter, limit: 0 };
        seen.push(entry);
        const cursor = {
          sort: () => cursor,
          limit: (n: number) => ((entry.limit = n), cursor),
          toArray: async () => rows.filter((r) => r.src === src),
        };
        return cursor;
      },
    });
    return { seen, db: { posts: () => col("posts"), postsShares: () => col("shares") } as never };
  };

  it.each(["hot", "popular"] as const)("ranks %s exactly like the reference formula", async (mode) => {
    const { db } = makeDb();
    const list = await buildRankedList(db, mode, NOW);
    const expected = rankPosts(rows, { mode, now: bucketNow(NOW) });
    expect(list.map((p) => String(p._id))).toEqual(expected.map((p) => String(p._id)));
  });

  it("reads a bounded, public-only window from each source", async () => {
    const { db, seen } = makeDb();
    await buildRankedList(db, "popular", NOW);
    expect(seen).toHaveLength(2);
    expect(seen.every((q) => q.limit === RANKED_WINDOWS.popular)).toBe(true);
    expect(seen.every((q) => q.filter === PUBLIC_MEDIA_FILTER)).toBe(true);
    const text = JSON.stringify(PUBLIC_MEDIA_FILTER);
    expect(text).toContain('"Image.0"');
    expect(text).toContain("scheduledFor");
    expect(text).toContain('"friends","me"'); // friends-only and private posts stay out of the shared list
  });
});
