/** @jest-environment node */
import { addInteractionFlags } from "@/lib/apiUtils";

type Row = Record<string, unknown>;
const calls: Record<string, number> = {};
const table = (name: string, rows: Row[], field: string) => ({
  find: (filter: Row) => {
    calls[name] = (calls[name] ?? 0) + 1;
    const ids = (filter[field] as { $in: unknown[] }).$in;
    return { toArray: async () => rows.filter((r) => ids.includes(r[field])) };
  },
});

const db = {
  postsLikes: () => table("likes", [{ postId: "p1", userId: "me" }], "postId"),
  postsBookmarks: () => table("bookmarks", [{ postId: "p2", userId: "me" }], "postId"),
  postsShares: () => table("shares", [{ OriginalPostId: "p3", UserId: "me" }], "OriginalPostId"),
  followers: () => table("followers", [{ followerId: "me", followedId: "alice" }], "followedId"),
} as never;

beforeEach(() => Object.keys(calls).forEach((k) => delete calls[k]));

it("flags a whole page with four queries, however many posts it has", async () => {
  const posts = Array.from({ length: 40 }, (_, i) => ({ PostID: `p${i}`, UserId: i % 2 ? "alice" : "bob" })) as never[];
  await addInteractionFlags(db, posts, "me");
  expect(calls).toEqual({ likes: 1, bookmarks: 1, shares: 1, followers: 1 });
});

it("sets the same flags the per-post lookups did", async () => {
  const posts = [
    { PostID: "p1", UserId: "alice" },
    { PostID: "p2", UserId: "bob" },
    { PostID: "p3", UserId: "me" },
    { PostID: "p4", UserId: "alice" },
  ] as never[];
  await addInteractionFlags(db, posts, "me");
  expect(posts).toEqual([
    { PostID: "p1", UserId: "alice", Liked: true, IsFollowing: true },
    { PostID: "p2", UserId: "bob", Bookmarked: true },
    { PostID: "p3", UserId: "me", Shared: true },
    { PostID: "p4", UserId: "alice", IsFollowing: true },
  ]);
});

it("does nothing for an empty page or a signed-out viewer", async () => {
  await addInteractionFlags(db, [], "me");
  const posts = [{ PostID: "p1", UserId: "alice" }] as never[];
  await addInteractionFlags(db, posts, "");
  expect(calls).toEqual({});
  expect(posts).toEqual([{ PostID: "p1", UserId: "alice" }]);
});
