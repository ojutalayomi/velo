/** @jest-environment node */
import { ObjectId } from "mongodb";

import { verifyToken } from "@/lib/auth";
import handler from "@/pages/api/users/[username]/connections";

const ids = { target: new ObjectId(), viewer: new ObjectId(), a: new ObjectId(), b: new ObjectId(), c: new ObjectId(), d: new ObjectId() };
const s = (o: ObjectId) => o.toString();

jest.mock("@/lib/auth", () => ({ verifyToken: jest.fn() }));

type Row = Record<string, unknown>;
let users: Row[];
let follows: Row[];
let requests: { requesterId: string; targetId: string }[] = [];
let blocks: Row[];

const matches = (row: Row, f: Row): boolean =>
  Object.entries(f).every(([k, want]) => {
    if (want && typeof want === "object" && "$nin" in (want as object)) return !(want as { $nin: unknown[] }).$nin.includes(row[k]);
    return row[k] === want;
  });

jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: jest.fn().mockImplementation(() => ({
    init: async () => ({
      users: () => ({
        findOne: async (f: Row) => users.find((u) => u.username === f.username) ?? null,
        find: (f: Row) => {
          const flags = f as { suspended?: unknown; isEmailConfirmed?: unknown; _id: { $in: ObjectId[] } };
          const ok = users.filter(
            (u) =>
              flags._id.$in.some((i) => i.equals(u._id as ObjectId)) &&
              (!flags.suspended || u.suspended !== true) &&
              (!flags.isEmailConfirmed || u.isEmailConfirmed !== false)
          );
          return { toArray: async () => ok };
        },
      }),
      followers: () => ({
        findOne: async (f: Row) => follows.find((r) => matches(r, f)) ?? null,
        find: (f: Row) => {
          const rows = follows.filter((r) => matches(r, f));
          const chain = { sort: () => chain, skip: () => chain, limit: () => chain, toArray: async () => rows };
          return chain;
        },
      }),
      followRequests: () => ({
        find: (f: { requesterId: string; targetId: { $in: string[] } }) => ({
          toArray: async () => requests.filter((r) => r.requesterId === f.requesterId && f.targetId.$in.includes(r.targetId)),
        }),
      }),
      blockedUsers: () => ({
        find: () => ({ toArray: async () => blocks }),
      }),
    }),
  })),
}));

const user = (id: ObjectId, extra: Row = {}) => ({ _id: id, username: `u${s(id).slice(-4)}`, name: "N", firstname: "N", lastname: "", ...extra });

beforeEach(() => {
  users = [user(ids.target, { username: "target" }), user(ids.a), user(ids.b, { suspended: true }), user(ids.c, { isEmailConfirmed: false }), user(ids.d)];
  follows = [ids.a, ids.b, ids.c, ids.d].map((f) => ({ followerId: s(f), followedId: s(ids.target), time: 1 }));
  blocks = [];
  requests = [];
  (verifyToken as jest.Mock).mockResolvedValue({ _id: s(ids.viewer) });
});

async function get() {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await handler({ method: "GET", query: { username: "target", type: "followers" }, cookies: { velo_12: "t" } } as never, res as never);
  return res;
}

it("leaves out suspended and unconfirmed accounts", async () => {
  const res = await get();
  expect(res.status).toHaveBeenCalledWith(200);
  const got = res.json.mock.calls[0][0].data.map((u: { _id: unknown }) => String(u._id));
  expect(got.sort()).toEqual([s(ids.a), s(ids.d)].sort());
});

it("leaves out anyone the viewer has blocked or been blocked by", async () => {
  blocks = [{ blockerId: s(ids.viewer), blockedId: s(ids.a) }, { blockerId: s(ids.d), blockedId: s(ids.viewer) }];
  const res = await get();
  expect(res.json.mock.calls[0][0].data).toEqual([]);
});

it("hides the lists of someone who blocked the viewer, or whom the viewer blocked", async () => {
  blocks = [{ blockerId: s(ids.target), blockedId: s(ids.viewer) }];
  expect((await get()).status).toHaveBeenCalledWith(404);
  blocks = [{ blockerId: s(ids.viewer), blockedId: s(ids.target) }];
  expect((await get()).status).toHaveBeenCalledWith(404);
});

it("treats a suspended account's lists as not found", async () => {
  users[0].suspended = true;
  expect((await get()).status).toHaveBeenCalledWith(404);
});

it("marks the accounts the viewer has asked to follow and is still waiting on", async () => {
  requests = [{ requesterId: s(ids.viewer), targetId: s(ids.a) }];
  const res = await get();
  const rows = res.json.mock.calls[0][0].data as { _id: unknown; isRequested: boolean }[];
  expect(rows.find((u) => String(u._id) === s(ids.a))?.isRequested).toBe(true);
  expect(rows.find((u) => String(u._id) === s(ids.d))?.isRequested).toBe(false);
});
