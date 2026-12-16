/** @jest-environment node */
import { ObjectId } from "mongodb";

import { acceptAllRequests, acceptRequest, addFollow, createRequest, deleteRequest, getRequestedIds, hasRequest } from "../followRequests";
import { getPrivateStrangerIds, isHiddenByPrivacy, canStartDm, canViewerSeeAuthor, privateAccountsOutOfReach, privateAddMessage, redactPrivateRow } from "../privateAccounts";
import { readableFilter } from "../postVisibility";

const OWNER = new ObjectId().toString();
const FAN = new ObjectId().toString();
const STRANGER = new ObjectId().toString();
const OPEN = new ObjectId().toString();

let users: { _id: ObjectId; isPrivate?: boolean; username?: string; followers: number; following: number }[];
let follows: { followerId: string; followedId: string; follow?: true }[];
let requests: { requesterId: string; targetId: string; time: string }[];

const matches = (row: Record<string, unknown>, filter: Record<string, unknown>): boolean =>
  Object.entries(filter).every(([k, v]) => {
    if (k === "$or") return (v as Record<string, unknown>[]).some((c) => matches(row, c));
    if (k === "$and") return (v as Record<string, unknown>[]).every((c) => matches(row, c));
    if (v && typeof v === "object" && "$in" in (v as object)) return (v as { $in: unknown[] }).$in.some((x) => String(x) === String(row[k]));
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
    { _id: new ObjectId(OWNER), isPrivate: true, username: "qaowner", followers: 0, following: 0 },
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

  it("tells which accounts the viewer is still waiting on, in one lookup", async () => {
    await createRequest(db, STRANGER, OWNER, "t");
    expect([...(await getRequestedIds(db, STRANGER, [OWNER, OPEN, FAN]))]).toEqual([OWNER]);
    expect((await getRequestedIds(db, FAN, [OWNER])).size).toBe(0);
    expect((await getRequestedIds(db, undefined, [OWNER])).size).toBe(0);
  });

  it("addFollow counts a pair once", async () => {
    expect(await addFollow(db, OPEN, OWNER, "t")).toBe(true);
    expect(await addFollow(db, OPEN, OWNER, "t")).toBe(false);
    expect(users.find((u) => u._id.toString() === OWNER)!.followers).toBe(1);
  });
});

describe("redactPrivateRow", () => {
  const row = { _id: OWNER, username: "o", name: "Owner", displayPicture: "pic", bio: "b", coverPhoto: "c", website: "w", location: "l", dob: "2000-01-01", followers: 3, isPrivate: true };

  it("drops the details of a private account from someone who doesn't follow it, and keeps who it is", () => {
    const out = redactPrivateRow(row, STRANGER, false) as Record<string, unknown>;
    for (const field of ["bio", "coverPhoto", "website", "location", "dob"]) expect(out).not.toHaveProperty(field);
    expect(out).toMatchObject({ username: "o", name: "Owner", displayPicture: "pic", followers: 3, canViewContent: false });
  });

  it("also drops them for a signed-out viewer", () => {
    expect(redactPrivateRow(row, undefined, false)).not.toHaveProperty("bio");
  });

  it("leaves a follower, the owner and public accounts alone", () => {
    expect(redactPrivateRow(row, FAN, true)).toBe(row);
    expect(redactPrivateRow(row, OWNER, false)).toBe(row);
    const open = { ...row, isPrivate: false };
    expect(redactPrivateRow(open, STRANGER, false)).toBe(open);
  });

  it("does not change the row it was given", () => {
    redactPrivateRow(row, STRANGER, false);
    expect(row.bio).toBe("b");
  });
});

describe("adding private accounts to a group", () => {
  it("refuses a private account the adder has no follow link with, and names it", async () => {
    const out = await privateAccountsOutOfReach(db, STRANGER, [OWNER, OPEN]);
    expect(out).toEqual([{ id: OWNER, username: "qaowner" }]);
    expect(privateAddMessage(out)).toBe("You can't add @qaowner to a group. Their account is private.");
  });

  it("allows it when the adder follows the account, or the account follows the adder", async () => {
    expect(await privateAccountsOutOfReach(db, FAN, [OWNER])).toEqual([]);
    follows.push({ followerId: OWNER, followedId: STRANGER });
    expect(await privateAccountsOutOfReach(db, STRANGER, [OWNER])).toEqual([]);
  });

  it("never blocks public accounts or the adder themselves", async () => {
    expect(await privateAccountsOutOfReach(db, STRANGER, [OPEN, FAN, STRANGER])).toEqual([]);
    expect(await privateAccountsOutOfReach(db, OWNER, [OWNER])).toEqual([]);
    expect(await privateAccountsOutOfReach(db, STRANGER, [])).toEqual([]);
  });

  it("words the message for several accounts", () => {
    expect(privateAddMessage([{ username: "a" }, { username: "b" }, { username: "c" }])).toBe(
      "You can't add @a, @b and @c to a group. Their accounts are private."
    );
  });
});
