/** @jest-environment node */
import { ObjectId } from "mongodb";

import { blockUser } from "../blocks";
import { planFollowCounts } from "../followCounts";
import { removeFollow, removeFollowsBetween } from "../follows";
import { createFakeUsers } from "./helpers/fakeUsers";

const A = new ObjectId().toString();
const B = new ObjectId().toString();
let edges: { followerId: string; followedId: string }[];
let users: ReturnType<typeof createFakeUsers>;
let blocks: { blockerId: string; blockedId: string }[];

const db = {
  followers: () => ({
    deleteOne: async (f: { followerId: string; followedId: string }) => {
      const i = edges.findIndex((e) => e.followerId === f.followerId && e.followedId === f.followedId);
      if (i >= 0) edges.splice(i, 1);
      return { deletedCount: i >= 0 ? 1 : 0 };
    },
  }),
  users: () => users.collection,
  followRequests: () => ({ deleteMany: async () => ({ deletedCount: 0 }) }),
  blockedUsers: () => ({
    createIndex: async () => "ok",
    updateOne: async (f: { blockerId: string; blockedId: string }) => {
      if (!blocks.some((b) => b.blockerId === f.blockerId && b.blockedId === f.blockedId)) blocks.push(f);
    },
  }),
} as never;

jest.mock("@/lib/mongodb", () => ({ MongoDBClient: class { async init() { return db; } } }));

const counts = (id: string) => {
  const u = users.docs.find((d) => String(d._id) === id)!;
  return [u.followers, u.following];
};

beforeEach(() => {
  edges = [{ followerId: A, followedId: B }, { followerId: B, followedId: A }];
  blocks = [];
  users = createFakeUsers([
    { _id: new ObjectId(A), followers: 1, following: 1 },
    { _id: new ObjectId(B), followers: 1, following: 1 },
  ]);
});

describe("removeFollow", () => {
  it("removes the follow and lowers both counters", async () => {
    expect(await removeFollow(db, A, B)).toBe(true);
    expect(edges).toEqual([{ followerId: B, followedId: A }]);
    expect(counts(A)).toEqual([1, 0]);
    expect(counts(B)).toEqual([0, 1]);
  });

  it("does nothing, and lowers nothing, when there was no follow (so two calls cannot both count)", async () => {
    await removeFollow(db, A, B);
    expect(await removeFollow(db, A, B)).toBe(false);
    expect(counts(B)).toEqual([0, 1]);
  });

  it("never takes a counter below zero", async () => {
    users.docs[1].followers = 0;
    await removeFollow(db, A, B);
    expect(counts(B)[0]).toBe(0);
  });
});

describe("blocking", () => {
  it("ends the follow in both directions and fixes every counter", async () => {
    await blockUser(A, B);
    expect(blocks).toEqual([{ blockerId: A, blockedId: B }]);
    expect(edges).toEqual([]);
    expect(counts(A)).toEqual([0, 0]);
    expect(counts(B)).toEqual([0, 0]);
  });

  it("works when only one of them followed the other", async () => {
    edges.splice(1, 1);
    users.docs[0].followers = 0;
    users.docs[1].following = 0;
    await blockUser(B, A);
    expect(edges).toEqual([]);
    expect(counts(A)).toEqual([0, 0]);
    expect(counts(B)).toEqual([0, 0]);
  });

  it("leaves other people's follows alone", async () => {
    const C = new ObjectId().toString();
    edges.push({ followerId: C, followedId: A });
    await removeFollowsBetween(db, A, B);
    expect(edges).toEqual([{ followerId: C, followedId: A }]);
  });
});

describe("planFollowCounts", () => {
  it("lists only accounts whose counters differ from the follows", () => {
    const fixes = planFollowCounts(
      [
        { _id: A, followers: 5, following: 0 },
        { _id: B, followers: 1, following: 2 },
        { _id: "nobody", followers: 3 },
      ],
      [{ _id: A, count: 2 }, { _id: B, count: 1 }],
      [{ _id: B, count: 2 }]
    );
    expect(fixes).toEqual([
      { _id: A, followers: 2, following: 0, was: { followers: 5, following: 0 } },
      { _id: "nobody", followers: 0, following: 0, was: { followers: 3, following: undefined } },
    ]);
  });
});
