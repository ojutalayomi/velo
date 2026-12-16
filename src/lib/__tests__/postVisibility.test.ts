/** @jest-environment node */
import type { MongoDBClient } from "@/lib/mongodb";
import { canViewerReadPost, canViewerReadPostId, canViewerReadThread, getMutualIds } from "@/lib/postAudience";
import {
  canReplyToPost,
  canViewPost,
  normalizeVisibility,
  readableFilter,
  replyPolicy,
  resolveAudience,
  visibleToFilter,
} from "@/lib/postVisibility";

const post = (Visibility: unknown, extra: Record<string, unknown> = {}) => ({ Visibility, UserId: "owner", ...extra });

describe("post visibility rules", () => {
  it("keeps old and unknown values public", () => {
    expect(normalizeVisibility("none")).toBe("everyone");
    expect(normalizeVisibility(undefined)).toBe("everyone");
    expect(normalizeVisibility("friends")).toBe("friends");
    expect(normalizeVisibility("me")).toBe("me");
  });

  it("derives replies from visibility, including for old clients", () => {
    expect(resolveAudience({ Visibility: "everyone", WhoCanComment: "none" })).toEqual({ Visibility: "everyone", WhoCanComment: "everyone" });
    expect(resolveAudience({ Visibility: "friends" })).toEqual({ Visibility: "friends", WhoCanComment: "friends" });
    expect(resolveAudience({ Visibility: "me" })).toEqual({ Visibility: "me", WhoCanComment: "none" });
    expect(resolveAudience({ Visibility: "none" })).toEqual({ Visibility: "everyone", WhoCanComment: "none" });
  });

  it("decides who sees and who replies", () => {
    expect(canViewPost(post("everyone"), undefined, false)).toBe(true);
    expect(canViewPost(post("friends"), "stranger", false)).toBe(false);
    expect(canViewPost(post("friends"), "friend", true)).toBe(true);
    expect(canViewPost(post("me"), "friend", true)).toBe(false);
    expect(canViewPost(post("me"), "owner", false)).toBe(true);
    expect(canReplyToPost(post("everyone"), undefined, false)).toBe(false);
    expect(canReplyToPost(post("friends"), "friend", true)).toBe(true);
    expect(canReplyToPost(post("me"), "friend", true)).toBe(false);
    const old = post("none", { WhoCanComment: "none" });
    expect(replyPolicy(old)).toBe("none");
    expect(canReplyToPost(old, "stranger", false)).toBe(false);
    expect(canReplyToPost(old, "owner", false)).toBe(true);
  });

  it("builds the list filter", () => {
    expect(visibleToFilter(undefined, ["m"]).$or).toHaveLength(1);
    expect(visibleToFilter("v", ["m"]).$or[2]).toEqual({ Visibility: "friends", UserId: { $in: ["m"] } });
    expect(readableFilter("v", [], "post").$and[0]).toEqual({ "post.scheduledFor": { $exists: false } });
  });
});

function fakeDb(opts: { following?: string[]; followers?: string[]; docs?: Record<string, Record<string, unknown>> } = {}) {
  const find = (rows: Record<string, unknown>[]) => ({ toArray: async () => rows });
  const byId = (id: string) => opts.docs?.[id] ?? null;
  return {
    followers: () => ({
      find: (query: { followerId?: string }) =>
        query.followerId && !("followedId" in query)
          ? find((opts.following ?? []).map((followedId) => ({ followedId })))
          : find((opts.followers ?? []).map((followerId) => ({ followerId }))),
    }),
    posts: () => ({ findOne: async ({ PostID }: { PostID: string }) => byId(PostID) }),
    postsShares: () => ({ findOne: async () => null }),
    postsComments: () => ({ findOne: async () => null }),
  } as unknown as MongoDBClient;
}

describe("audience helpers", () => {
  it("friends are the people who follow you back", async () => {
    expect(await getMutualIds(fakeDb({ following: ["a", "b"], followers: ["b"] }), "me")).toEqual(["b"]);
    expect(await getMutualIds(fakeDb(), "me")).toEqual([]);
  });

  it("hides restricted and unpublished posts from strangers, not from the author or a friend", async () => {
    const stranger = fakeDb();
    expect(await canViewerReadPost(stranger, post("friends"), "viewer")).toBe(false);
    expect(await canViewerReadPost(stranger, post("friends"), undefined)).toBe(false);
    expect(await canViewerReadPost(stranger, post("me"), "viewer")).toBe(false);
    expect(await canViewerReadPost(stranger, post("everyone", { scheduledFor: "2030-01-01T00:00:00.000Z" }), "viewer")).toBe(false);
    expect(await canViewerReadPost(stranger, post("everyone", { scheduledFor: "2030-01-01T00:00:00.000Z" }), "owner")).toBe(true);
    expect(await canViewerReadPost(stranger, post("me"), "owner")).toBe(true);
    expect(await canViewerReadPost(stranger, post("everyone"), undefined)).toBe(true);
    const friend = fakeDb({ following: ["owner"], followers: ["owner"] });
    expect(await canViewerReadPost(friend, post("friends"), "viewer")).toBe(true);
  });

  it("reads a reply through the post it answers", async () => {
    const db = fakeDb({ docs: { root: post("friends", { PostID: "root" }) } });
    const reply = { Type: "comment", ParentId: "root", Visibility: "everyone", UserId: "other" };
    expect(await canViewerReadThread(db, reply, "viewer")).toBe(false);
    expect(await canViewerReadPostId(db, "root", "owner")).toBe(true);
    expect(await canViewerReadPostId(db, "missing", "owner")).toBe(false);
  });
});
