/** @jest-environment node */
import { ObjectId } from "mongodb";

import { acceptAllRequests, acceptRequest, addFollow, createRequest, deleteRequest, hasRequest } from "../followRequests";
import { getPrivateStrangerIds, isHiddenByPrivacy, canStartDm, canViewerSeeAuthor } from "../privateAccounts";
import { readableFilter } from "../postVisibility";

const OWNER = new ObjectId().toString();
const FAN = new ObjectId().toString();
const STRANGER = new ObjectId().toString();
const OPEN = new ObjectId().toString();

let users: { _id: ObjectId; isPrivate?: boolean; followers: number; following: number }[];
let follows: { followerId: string; followedId: string; follow?: true }[];
let requests: { requesterId: string; targetId: string; time: string }[];

const matches = (row: Record<string, unknown>, filter: Record<string, unknown>): boolean =>
  Object.entries(filter).every(([k, v]) => {
    if (k === "$or") return (v as Record<string, unknown>[]).some((c) => matches(row, c));
    if (k === "$and") return (v as Record<string, unknown>[]).every((c) => matches(row, c));
    if (v && typeof v === "object" && "$in" in (v as object)) return (v as { $in: unknown[] }).$in.includes(row[k]);
    if (v && typeof v === "object" && "$exists" in (v as object)) return ((v as { $exists: boolean }).$exists) === (row[k] !== undefined);
    return row[k] === v;
  });

const db = {
  users: () => ({
    createIndex: async () => "ok",
    find: (f: Record<string, unknown>) => ({ toArray: async () => users.filter((u) => matches(u as never, f)) }),
    findOne: async (f: { _id: ObjectId }) => users.find((u) => u._id.toString() === f._id.toString()) ?? null,
    updateOne: async (f: { _id: ObjectId }, u: { $inc: Record<string, number> }) => {
      const doc = users.find((x) => x._id.toString() === f._id.toString());
      if (doc) for (const [k, n] of Object.entries(u.$inc)) (doc as never as Record<string, number>)[k] += n;
      return {};
    },
  }),
  followers: () => ({
    find: (f: Record<string, unknown>) => ({ toArray: async () => follows.filter((r) => matches(r as never, f)) }),
    findOne: async (f: Record<string, unknown>) => follows.find((r) => matches(r as never, f)) ?? null,
    updateOne: async (f: { followerId: string; followedId: string }) => {
      if (follows.some((r) => r.followerId === f.followerId && r.followedId === f.followedId)) return { upsertedCount: 0 };
      follows.push({ ...f });
      return { upsertedCount: 1 };
    },
  }),
  followRequests: () => ({
    createIndex: async () => "ok",
    find: (f: Record<string, unknown>) => ({ toArray: async () => requests.filter((r) => matches(r as never, f)) }),
    findOne: async (f: Record<string, unknown>) => requests.find((r) => matches(r as never, f)) ?? null,
    updateOne: async (f: { requesterId: string; targetId: string }, u: { $setOnInsert: { time: string } }) => {
      if (requests.some((r) => r.requesterId === f.requesterId && r.targetId === f.targetId)) return { upsertedCount: 0 };
      requests.push({ ...f, time: u.$setOnInsert.time });
      return { upsertedCount: 1 };
    },
    deleteOne: async (f: { requesterId: string; targetId: string }) => {
      const i = requests.findIndex((r) => r.requesterId === f.requesterId && r.targetId === f.targetId);
      if (i >= 0) requests.splice(i, 1);
      return { deletedCount: i >= 0 ? 1 : 0 };
    },
  }),
} as never;

beforeEach(() => {
  users = [
    { _id: new ObjectId(OWNER), isPrivate: true, followers: 0, following: 0 },
    { _id: new ObjectId(FAN), followers: 0, following: 0 },
    { _id: new ObjectId(STRANGER), followers: 0, following: 0 },
    { _id: new ObjectId(OPEN), followers: 0, following: 0 },
  ];
  follows = [{ followerId: FAN, followedId: OWNER }];
  requests = [];
});

describe("isHiddenByPrivacy", () => {
  const base = { authorId: OWNER, viewerId: STRANGER, follows: false };
  it("never hides a public account", () => expect(isHiddenByPrivacy({ ...base, isPrivate: false })).toBe(false));
  it("hides a private account from a stranger and from signed-out visitors", () => {
    expect(isHiddenByPrivacy({ ...base, isPrivate: true })).toBe(true);
    expect(isHiddenByPrivacy({ ...base, isPrivate: true, viewerId: undefined })).toBe(true);
  });
  it("shows it to followers and to the owner", () => {
    expect(isHiddenByPrivacy({ ...base, isPrivate: true, follows: true })).toBe(false);
    expect(isHiddenByPrivacy({ ...base, isPrivate: true, viewerId: OWNER })).toBe(false);
  });
});

describe("who can see a private account's posts", () => {
  it("lists the private account for a stranger and for nobody signed in, never for a follower or the owner", async () => {
    expect(await getPrivateStrangerIds(db, STRANGER)).toEqual([OWNER]);
    expect(await getPrivateStrangerIds(db, undefined)).toEqual([OWNER]);
    expect(await getPrivateStrangerIds(db, FAN)).toEqual([]);
    expect(await getPrivateStrangerIds(db, OWNER)).toEqual([]);
  });

  it("a follow that was cancelled (follow: false row) no longer counts", async () => {
    follows = [{ followerId: FAN, followedId: OWNER, follow: false as never }];
    expect(await getPrivateStrangerIds(db, FAN)).toEqual([OWNER]);
  });

  it("answers for a single author the same way", async () => {
    expect(await canViewerSeeAuthor(db, OWNER, STRANGER)).toBe(false);
    expect(await canViewerSeeAuthor(db, OWNER, undefined)).toBe(false);
    expect(await canViewerSeeAuthor(db, OWNER, FAN)).toBe(true);
    expect(await canViewerSeeAuthor(db, OWNER, OWNER)).toBe(true);
    expect(await canViewerSeeAuthor(db, OPEN, STRANGER)).toBe(true);
  });

  it("puts the hidden authors into the post filter", () => {
    const filter = readableFilter(STRANGER, [], "", [OWNER]);
    expect(filter.$and).toContainEqual({ UserId: { $nin: [OWNER] } });
    expect(readableFilter(STRANGER, [], "post", [OWNER]).$and).toContainEqual({ "post.UserId": { $nin: [OWNER] } });
    expect(readableFilter(STRANGER, []).$and).toHaveLength(2);
  });
});

describe("messaging a private account", () => {
  it("strangers can't start a DM; followers and accounts it follows can; public accounts always", async () => {
    expect(await canStartDm(db, STRANGER, OWNER)).toBe(false);
    expect(await canStartDm(db, FAN, OWNER)).toBe(true);
    follows.push({ followerId: OWNER, followedId: STRANGER });
    expect(await canStartDm(db, STRANGER, OWNER)).toBe(true);
    expect(await canStartDm(db, STRANGER, OPEN)).toBe(true);
  });
});

describe("follow requests", () => {
  it("one request per pair, accepted into exactly one follow with both counters moved", async () => {
    expect(await createRequest(db, STRANGER, OWNER, "t")).toBe(true);
    expect(await createRequest(db, STRANGER, OWNER, "t")).toBe(false);
    expect(await hasRequest(db, STRANGER, OWNER)).toBe(true);

    expect(await acceptRequest(db, STRANGER, OWNER, "t2")).toBe(true);
    expect(await acceptRequest(db, STRANGER, OWNER, "t2")).toBe(false); // a second tap does nothing
    expect(follows.filter((f) => f.followerId === STRANGER)).toHaveLength(1);
    expect(users.find((u) => u._id.toString() === OWNER)!.followers).toBe(1);
    expect(users.find((u) => u._id.toString() === STRANGER)!.following).toBe(1);
    expect(await hasRequest(db, STRANGER, OWNER)).toBe(false);
    expect(await getPrivateStrangerIds(db, STRANGER)).toEqual([]);
  });

  it("a rejected or cancelled request leaves no follow", async () => {
    await createRequest(db, STRANGER, OWNER, "t");
    expect(await deleteRequest(db, STRANGER, OWNER)).toBe(true);
    expect(await deleteRequest(db, STRANGER, OWNER)).toBe(false);
    expect(follows.some((f) => f.followerId === STRANGER)).toBe(false);
  });

  it("going public accepts everyone who was waiting", async () => {
    await createRequest(db, STRANGER, OWNER, "t");
    await createRequest(db, OPEN, OWNER, "t");
    expect((await acceptAllRequests(db, OWNER, "later")).sort()).toEqual([STRANGER, OPEN].sort());
    expect(requests).toHaveLength(0);
    expect(users.find((u) => u._id.toString() === OWNER)!.followers).toBe(2);
  });

  it("addFollow counts a pair once", async () => {
    expect(await addFollow(db, OPEN, OWNER, "t")).toBe(true);
    expect(await addFollow(db, OPEN, OWNER, "t")).toBe(false);
    expect(users.find((u) => u._id.toString() === OWNER)!.followers).toBe(1);
  });
});
