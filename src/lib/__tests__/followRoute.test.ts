/** @jest-environment node */
import handle from "@/pages/api/follow";

const A = "64b7f0c2a1b2c3d4e5f60718"; // the signed-in user
const B = "64b7f0c2a1b2c3d4e5f60999";
const GHOST = "64b7f0c2a1b2c3d4e5f60aaa";

type Call = { filter: Record<string, unknown>; update: Record<string, unknown> };
let followRows: Set<string>;
let userUpdates: Call[];
let blocks: { blockerId: string; blockedId: string }[];
let userIds: Set<string>;
let privateIds: Set<string>;
let requestRows: Set<string>;
const userReads = { count: 0 };
const emit = jest.fn();
const verifyToken = jest.fn();

jest.mock("@/lib/auth", () => ({ verifyToken: (...a: unknown[]) => verifyToken(...a) }));
jest.mock("@/lib/socket", () => ({ emitViaSocketServer: (...a: unknown[]) => emit(...a) }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return {
        users: () => ({
          findOne: async (f: { _id: { toString(): string } }) => {
            userReads.count++;
            return userIds.has(f._id.toString())
              ? { _id: f._id, username: "u", followers: 1, following: 1, isPrivate: privateIds.has(f._id.toString()) }
              : null;
          },
          updateOne: async (filter: Record<string, unknown>, update: Record<string, unknown>) => {
            userUpdates.push({ filter, update });
            return {};
          },
          findOneAndUpdate: async (filter: { _id: { toString(): string } }, update: Record<string, unknown>) => {
            userUpdates.push({ filter, update });
            return userIds.has(filter._id.toString()) ? { _id: filter._id, username: "u", followers: 2, following: 2 } : null;
          },
        }),
        followRequests: () => ({
          createIndex: async () => "ok",
          updateOne: async (f: { requesterId: string; targetId: string }) => {
            const key = `${f.requesterId}>${f.targetId}`;
            const had = requestRows.has(key);
            requestRows.add(key);
            return { upsertedCount: had ? 0 : 1 };
          },
          deleteOne: async (f: { requesterId: string; targetId: string }) => ({
            deletedCount: requestRows.delete(`${f.requesterId}>${f.targetId}`) ? 1 : 0,
          }),
        }),
        followers: () => ({
          findOne: async (f: { followerId: string; followedId: string }) =>
            followRows.has(`${f.followerId}>${f.followedId}`) ? { _id: "row" } : null,
          updateOne: async (f: { followerId: string; followedId: string }) => {
            const key = `${f.followerId}>${f.followedId}`;
            const had = followRows.has(key);
            followRows.add(key);
            return { upsertedCount: had ? 0 : 1 };
          },
          deleteOne: async (f: { followerId: string; followedId: string }) => ({
            deletedCount: followRows.delete(`${f.followerId}>${f.followedId}`) ? 1 : 0,
          }),
        }),
        blockedUsers: () => ({
          findOne: async (f: { $or: { blockerId: string; blockedId: string }[] }) =>
            blocks.find((b) => f.$or.some((c) => c.blockerId === b.blockerId && c.blockedId === b.blockedId)) ?? null,
        }),
      };
    }
  },
}));

function call(body: unknown, cookies: Record<string, string> = { velo_12: "tok" }) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  return handle({ method: "POST", body, cookies } as never, res as never).then(() => ({
    status: res.status.mock.calls[0]?.[0] ?? 200,
    body: res.json.mock.calls[0]?.[0],
  }));
}
const follow = (over: Record<string, unknown> = {}) => call({ followerId: A, followedId: B, follow: true, ...over });
const counterIncs = () => userUpdates.map((u) => JSON.stringify(u.update));

beforeEach(() => {
  followRows = new Set();
  userUpdates = [];
  userReads.count = 0;
  blocks = [];
  userIds = new Set([A, B]);
  privateIds = new Set();
  requestRows = new Set();
  emit.mockReset();
  emit.mockResolvedValue(undefined);
  verifyToken.mockReset();
  verifyToken.mockResolvedValue({ _id: A });
});

it("follows and bumps both counters once", async () => {
  expect(await follow()).toMatchObject({ status: 200, body: { message: "User is now following the target user" } });
  expect(followRows.has(`${A}>${B}`)).toBe(true);
  expect(counterIncs().sort()).toEqual(['{"$inc":{"followers":1}}', '{"$inc":{"following":1}}']);
  expect(emit).toHaveBeenCalledWith(A, "follow", expect.objectContaining({ following: true }));
});

it("two simultaneous follows count once", async () => {
  const [first, second] = await Promise.all([follow(), follow()]);
  expect([first.body.alreadyFollowing, second.body.alreadyFollowing].filter(Boolean)).toHaveLength(1);
  expect(userUpdates).toHaveLength(2); // one follow's worth of counter updates, not two
});

it("is idempotent when already following", async () => {
  await follow();
  userUpdates = [];
  expect(await follow()).toMatchObject({ status: 200, body: { alreadyFollowing: true } });
  expect(userUpdates).toHaveLength(0);
});

it("refuses to follow yourself", async () => {
  expect(await follow({ followedId: A })).toMatchObject({ status: 400 });
  expect(followRows.size).toBe(0);
});

it("answers an invalid id with 400 and no internal error text", async () => {
  for (const followedId of ["undefined", "123", { $ne: null }]) {
    const out = await follow({ followedId });
    expect(out.status).toBe(400);
    expect(JSON.stringify(out.body)).not.toMatch(/BSON|ObjectId|hex|24/i);
  }
});

it("will not follow an account that does not exist, and leaves no stray row", async () => {
  expect(await follow({ followedId: GHOST })).toMatchObject({ status: 404 });
  expect(followRows.size).toBe(0);
  expect(userUpdates).toHaveLength(0);
});

it("will not follow across a block in either direction, with the same answer", async () => {
  blocks = [{ blockerId: B, blockedId: A }];
  const blockedByThem = await follow();
  blocks = [{ blockerId: A, blockedId: B }];
  const blockedByMe = await follow();
  expect(blockedByThem).toEqual({ status: 403, body: { message: "You can't follow this account" } });
  expect(blockedByMe).toEqual(blockedByThem);
  expect(followRows.size).toBe(0);
  expect(emit).not.toHaveBeenCalled();
});

it("cannot follow as somebody else", async () => {
  expect((await follow({ followerId: B, followedId: A })).status).toBe(403);
  expect(followRows.size).toBe(0);
});

it("ignores a client-supplied time", async () => {
  await follow({ time: "1999-01-01T00:00:00.000Z" });
  const payload = emit.mock.calls[0][2];
  expect(payload.time).not.toBe("1999-01-01T00:00:00.000Z");
  expect(new Date(payload.time).getFullYear()).toBeGreaterThanOrEqual(2025);
});

it("unfollows and lowers the counters, never below zero", async () => {
  await follow();
  userUpdates = [];
  expect(await follow({ follow: false })).toMatchObject({ status: 200, body: { message: "User has now unfollowed the target user" } });
  expect(followRows.size).toBe(0);
  expect(userUpdates.map((u) => u.filter)).toEqual(
    expect.arrayContaining([expect.objectContaining({ followers: { $gt: 0 } }), expect.objectContaining({ following: { $gt: 0 } })])
  );
});

it("unfollowing someone you do not follow changes nothing", async () => {
  expect(await follow({ follow: false })).toMatchObject({ status: 200, body: { notFollowing: true } });
  expect(userUpdates).toHaveLength(0);
});

it("lets you unfollow across a block or an account that is gone", async () => {
  followRows.add(`${A}>${B}`);
  blocks = [{ blockerId: B, blockedId: A }];
  expect((await follow({ follow: false })).status).toBe(200);
  followRows.add(`${A}>${GHOST}`);
  expect((await follow({ followedId: GHOST, follow: false })).status).toBe(200);
});

it("asks for sign-in without a cookie or with a bad one", async () => {
  expect((await call({ followerId: A, followedId: B, follow: true }, {})).status).toBe(401);
  verifyToken.mockRejectedValue(new Error("bad token"));
  expect((await follow()).status).toBe(401);
});

it("never returns the underlying error text", async () => {
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  emit.mockRejectedValue(new Error("secret socket failure"));
  userIds = new Set([A, B]);
  verifyToken.mockResolvedValue({ _id: A });
  // a database failure outside the socket try/catch
  const originalHas = userIds.has.bind(userIds);
  userIds.has = () => {
    throw new Error("connection string leaked");
  };
  const out = await follow();
  userIds.has = originalHas;
  expect(out).toEqual({ status: 500, body: { message: "Internal Server Error" } });
});

describe("how many reads a follow costs", () => {
  it("reads the target once and the counters come back from the updates, not extra reads", async () => {
    await follow();
    expect(userReads.count).toBe(1); // the target, to answer 404 / already following
    expect(userUpdates).toHaveLength(2);
  });

  it("an already-following tap reads nothing about the follower", async () => {
    await follow();
    userReads.count = 0;
    await follow();
    expect(userReads.count).toBe(1);
  });

  it("tells the socket server both people after the counters moved", async () => {
    await follow();
    expect(emit).toHaveBeenCalledWith(
      A,
      "follow",
      expect.objectContaining({
        followedDetails: expect.objectContaining({ followers: 2, isFollowing: true }),
        followerDetails: expect.objectContaining({ following: 2 }),
      })
    );
  });

  it("an unfollow that removed nothing makes one read and tells nobody", async () => {
    userReads.count = 0;
    expect(await call({ followerId: A, followedId: B, follow: false })).toMatchObject({ body: { notFollowing: true } });
    expect(userReads.count).toBe(1);
    expect(emit).not.toHaveBeenCalled();
  });

  it("a real unfollow reads both accounts once, after removing, and tells the socket server", async () => {
    await follow();
    userReads.count = 0;
    await call({ followerId: A, followedId: B, follow: false });
    expect(userReads.count).toBe(2);
    expect(emit).toHaveBeenCalledWith(A, "unfollow", expect.objectContaining({ following: false }));
  });
});

describe("private accounts", () => {
  beforeEach(() => privateIds.add(B));

  it("turns a follow of a private account into a request: no follow, no counters", async () => {
    expect(await follow()).toMatchObject({ status: 200, body: { requested: true } });
    expect(followRows.has(`${A}>${B}`)).toBe(false);
    expect(requestRows.has(`${A}>${B}`)).toBe(true);
    expect(userUpdates).toHaveLength(0);
    expect(emit).toHaveBeenCalledWith(A, "followRequest", expect.objectContaining({ targetId: B }));
  });

  it("asking twice is still one request and tells the owner once", async () => {
    await follow();
    emit.mockClear();
    expect(await follow()).toMatchObject({ status: 200, body: { requested: true } });
    expect(requestRows.size).toBe(1);
    expect(emit).not.toHaveBeenCalled();
  });

  it("taking the request back is not an unfollow", async () => {
    await follow();
    emit.mockClear();
    expect(await follow({ follow: false })).toMatchObject({ status: 200, body: { cancelled: true } });
    expect(requestRows.size).toBe(0);
    expect(userUpdates).toHaveLength(0);
    expect(emit).toHaveBeenCalledWith(A, "followRequestCancelled", { targetId: B });
  });

  it("someone who already follows before the account went private stays a follower", async () => {
    followRows.add(`${A}>${B}`);
    expect(await follow()).toMatchObject({ status: 200, body: { alreadyFollowing: true } });
    expect(requestRows.size).toBe(0);
  });
});
