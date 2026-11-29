/** @jest-environment node */
import { ObjectId } from "mongodb";

import type { MongoDBClient } from "../mongodb";
import {
  buildCaptionRegex,
  captionSearchPipeline,
  fetchPostsByCaptionMatch,
  SEARCH_MAX_MATCHES,
  SEARCH_SCAN_PER_SOURCE,
} from "../postSearch";
import { extractHashtags } from "../trends";

// Importing and using this module must never create a second MongoDB connection.
jest.mock("../mongodb", () => ({
  MongoDBClient: jest.fn(() => {
    throw new Error("unexpected init");
  }),
}));

describe("caption search patterns", () => {
  it("matches complete ASCII hashtag tokens case-insensitively, not prefixes", () => {
    const regex = new RegExp(buildCaptionRegex("hashtag", "  Velo  ")!, "i");
    for (const caption of ["#velo", "text#VELO!", "##velo", "#velo-é", "#velo東京"]) {
      expect(regex.test(caption)).toBe(true);
      expect(extractHashtags(caption)).toContain("velo");
    }
    for (const caption of ["#velocity", "#velo_more", "#velo2", "velo", "#_velo"]) {
      expect(regex.test(caption)).toBe(false);
      expect(extractHashtags(caption)).not.toContain("velo");
    }

    const underscore = new RegExp(buildCaptionRegex("hashtag", "tag_")!, "i");
    expect(underscore.test("#tag_!")).toBe(true);
    expect(underscore.test("#tag_more")).toBe(false);
  });
  it.each(["", "#velo", "a-b", "a.b", "a|b", "café", "東京"])(
    "rejects non-token hashtag %p",
    (term) => {
      expect(buildCaptionRegex("hashtag", term)).toBeNull();
    }
  );
  it("escapes free text without changing it to token search", () => {
    const regex = new RegExp(buildCaptionRegex("text", "  a.b [x]  ")!, "i");
    expect(regex.test("prefix A.B [x]suffix")).toBe(true);
    expect(regex.test("aXb x")).toBe(false);
  });
});

describe("bounded, shared caption queries", () => {
  const hit = (n: number, UserId = "a") => ({
    _id: new ObjectId(n.toString(16).padStart(24, "0")),
    UserId,
    TimeOfPost: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString(),
  });
  const makeDb = (bySource: Record<"posts" | "shares" | "comments", ReturnType<typeof hit>[]>) => {
    const aggregates: { src: string; pipeline: unknown[]; options: unknown }[] = [];
    const finds: { src: string; filter: { _id: { $in: ObjectId[] } } }[] = [];
    const col = (src: "posts" | "shares" | "comments") => ({
      aggregate: (pipeline: unknown[], options: unknown) => {
        aggregates.push({ src, pipeline, options });
        return { toArray: async () => bySource[src] };
      },
      find: (filter: { _id: { $in: ObjectId[] } }) => {
        finds.push({ src, filter });
        return {
          toArray: async () =>
            bySource[src]
              .filter((row) => filter._id.$in.some((id) => String(id) === String(row._id)))
              .map((row) => ({ ...row, PostID: `${src}-${row._id}` })),
        };
      },
    });
    const db = { posts: () => col("posts"), postsShares: () => col("shares"), postsComments: () => col("comments") };
    return { db: db as unknown as MongoDBClient, aggregates, finds };
  };

  it("searches only a bounded, public, index-ordered slice of each collection", () => {
    const pipeline = captionSearchPipeline("velo");
    expect(pipeline[0]).toEqual({
      $match: { Visibility: "everyone", scheduledFor: { $exists: false }, hidden: { $ne: true } },
    });
    expect(pipeline[1]).toEqual({ $sort: { TimeOfPost: -1, _id: -1 } });
    // the scan limit comes before the caption test, so the test runs on a bounded number of posts
    expect(pipeline[2]).toEqual({ $limit: SEARCH_SCAN_PER_SOURCE });
    expect(pipeline[3]).toEqual({ $match: { Caption: { $regex: "velo", $options: "i" } } });
    expect(pipeline[4]).toEqual({ $limit: SEARCH_MAX_MATCHES });
  });

  it("merges posts, shares and replies newest first, and pages the merged list", async () => {
    const { db } = makeDb({ posts: [hit(5), hit(1)], shares: [hit(4), hit(2)], comments: [hit(3)] });
    const page1 = await fetchPostsByCaptionMatch(db, { kind: "text", term: "merge-a", skip: 0, limit: 2 });
    expect(page1.posts.map((p) => p.PostID)).toEqual([expect.stringContaining("posts-"), expect.stringContaining("shares-")]);
    expect(page1.hasMore).toBe(true);
    const all = await fetchPostsByCaptionMatch(db, { kind: "text", term: "merge-a", skip: 0, limit: 10 });
    expect(all.posts).toHaveLength(5);
    expect(all.hasMore).toBe(false);
    expect(all.posts.map((p) => (p as unknown as { TimeOfPost: string }).TimeOfPost)).toEqual(
      [5, 4, 3, 2, 1].map((n) => hit(n).TimeOfPost)
    );
  });

  it("scans once per term for every viewer, then removes each viewer's blocked authors", async () => {
    const { db, aggregates } = makeDb({ posts: [hit(3, "x"), hit(2, "y"), hit(1, "x")], shares: [], comments: [] });
    const a = await fetchPostsByCaptionMatch(db, { kind: "hashtag", term: "shared", skip: 0, limit: 10 });
    const b = await fetchPostsByCaptionMatch(db, { kind: "hashtag", term: "SHARED", skip: 0, limit: 10, excludeAuthorIds: ["x"] });
    expect(a.posts).toHaveLength(3);
    expect(b.posts).toHaveLength(1);
    expect(aggregates).toHaveLength(3); // one per collection, not per request
    expect(aggregates.every((q) => (q.options as { maxTimeMS: number }).maxTimeMS > 0)).toBe(true);
  });

  it("re-reads every page with the public filter, so a post hidden since the scan is dropped", async () => {
    const { db, finds } = makeDb({ posts: [hit(2)], shares: [], comments: [] });
    await fetchPostsByCaptionMatch(db, { kind: "text", term: "reread", skip: 0, limit: 5 });
    expect(finds[0].filter).toMatchObject({ Visibility: "everyone", hidden: { $ne: true }, scheduledFor: { $exists: false } });
  });

  it("does not query invalid tags or empty text", async () => {
    const posts = jest.fn();
    const db = { posts } as unknown as MongoDBClient;
    for (const [kind, term] of [
      ["hashtag", "a.*"],
      ["text", "  "],
    ] as const) {
      expect(await fetchPostsByCaptionMatch(db, { kind, term, skip: 0, limit: 5 })).toEqual({ posts: [], hasMore: false });
    }
    expect(posts).not.toHaveBeenCalled();
  });
});
