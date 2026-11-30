/** @jest-environment node */
import { ObjectId } from "mongodb";

import { clearTopPeople, PEOPLE_PROJECTION, suggestPeople, TOP_PEOPLE } from "@/lib/explorePeople";
import type { MongoDBClient } from "@/lib/mongodb";

const oid = (n: number) => new ObjectId(n.toString(16).padStart(24, "0"));
const ids = (docs: { _id: ObjectId }[]) => docs.map((d) => String(d._id));

type Query = { filter: Record<string, unknown>; options?: Record<string, unknown>; skip?: number; limit?: number };

function setup(opts: { total?: number; follows?: number[]; blocks?: { blockerId: string; blockedId: string }[] } = {}) {
  const total = opts.total ?? 1000;
  // The most-followed first, like the real index order.
  const everyone = Array.from({ length: total }, (_, i) => ({ _id: oid(i + 1), username: `u${i}`, followers: total - i, password: "hash" }));
  const userQueries: Query[] = [];
  const followQueries: Query[] = [];
  const blockQueries: Query[] = [];
  const db = {
    users: () => ({
      find: (filter: Record<string, unknown>, options?: Record<string, unknown>) => {
        const q: Query = { filter, options };
        userQueries.push(q);
        const excluded = new Set<string>(
          ((filter._id as { $nin?: ObjectId[] } | undefined)?.$nin ?? []).map((id) => String(id))
        );
        const cursor = {
          sort: () => cursor,
          skip: (n: number) => ((q.skip = n), cursor),
          limit: (n: number) => ((q.limit = n), cursor),
          toArray: async () => {
            const rows = everyone.filter((u) => !excluded.has(String(u._id))).slice(q.skip ?? 0, (q.skip ?? 0) + (q.limit ?? total));
            // honour the projection like the database does
            return rows.map((u) => ({ _id: u._id, username: u.username, followers: u.followers }));
          },
        };
        return cursor;
      },
    }),
    followers: () => ({
      find: (filter: Record<string, unknown>) => {
        followQueries.push({ filter });
        const wanted = new Set(((filter.followedId as { $in?: string[] })?.$in ?? []).map(String));
        const rows = (opts.follows ?? []).map((n) => ({ followedId: String(oid(n)) })).filter((r) => wanted.size === 0 || wanted.has(r.followedId));
        return { toArray: async () => rows };
      },
    }),
    blockedUsers: () => ({
      find: (filter: Record<string, unknown>) => {
        blockQueries.push({ filter });
        return { toArray: async () => opts.blocks ?? [] };
      },
    }),
  } as unknown as MongoDBClient;
  return { db, userQueries, followQueries, blockQueries };
}

const viewer = String(oid(5000));
beforeEach(() => clearTopPeople());

it("reads the top accounts once, with only the safe fields, for any number of anonymous requests", async () => {
  const { db, userQueries } = setup();
  for (let i = 0; i < 20; i++) await suggestPeople(db, null, 0, 12);
  expect(userQueries).toHaveLength(1);
  expect(userQueries[0].options).toEqual({ projection: PEOPLE_PROJECTION });
  expect(JSON.stringify(PEOPLE_PROJECTION)).not.toMatch(/password|email|token/i);
  expect(userQueries[0].limit).toBe(TOP_PEOPLE);
  expect(userQueries[0].filter).toMatchObject({ suspended: { $ne: true }, isEmailConfirmed: { $ne: false } });
});

it("pages the list in follower order and says whether more follows", async () => {
  const { db } = setup();
  const first = await suggestPeople(db, null, 0, 12);
  expect(ids(first.users)).toEqual(Array.from({ length: 12 }, (_, i) => String(oid(i + 1))));
  expect(first.hasMore).toBe(true);
  const second = await suggestPeople(db, null, 12, 12);
  expect(String(second.users[0]._id)).toBe(String(oid(13)));
});

it("leaves out people the viewer follows, and anyone blocked in either direction", async () => {
  const { db } = setup({
    follows: [1, 2],
    blocks: [
      { blockerId: viewer, blockedId: String(oid(3)) },
      { blockerId: String(oid(4)), blockedId: viewer },
    ],
  });
  const { users } = await suggestPeople(db, viewer, 0, 5);
  expect(ids(users)).toEqual([5, 6, 7, 8, 9].map((n) => String(oid(n))));
});

it("never suggests the viewer to themselves", async () => {
  const { db } = setup();
  const me = String(oid(1));
  const { users } = await suggestPeople(db, me, 0, 3);
  expect(ids(users)).not.toContain(me);
});

it("asks about follows and blocks only among the accounts it might suggest", async () => {
  const { db, followQueries, blockQueries } = setup({ follows: [1] });
  await suggestPeople(db, viewer, 0, 12);
  const wanted = (followQueries[0].filter.followedId as { $in: string[] }).$in;
  expect(wanted).toHaveLength(TOP_PEOPLE);
  expect(JSON.stringify(blockQueries[0].filter)).toContain("$in");
  expect(followQueries).toHaveLength(1);
  expect(blockQueries).toHaveLength(1);
});

it("falls back to the full query when the viewer has used up the shared list", async () => {
  // Follows the first 295 of the top 300: only 5 left in the list, but the viewer wants more.
  const { db, userQueries } = setup({ follows: Array.from({ length: 295 }, (_, i) => i + 1) });
  const { users, hasMore } = await suggestPeople(db, viewer, 0, 12);
  expect(userQueries).toHaveLength(2); // the shared list, then the direct query
  const direct = userQueries[1];
  expect((direct.filter._id as { $nin: ObjectId[] }).$nin.length).toBeGreaterThan(0);
  expect(direct.skip).toBe(0);
  expect(direct.limit).toBe(13);
  expect(direct.options).toEqual({ projection: PEOPLE_PROJECTION });
  expect(users).toHaveLength(12);
  expect(String(users[0]._id)).toBe(String(oid(296)));
  expect(hasMore).toBe(true);
});

it("a small user base never needs the fallback", async () => {
  const { db, userQueries } = setup({ total: 40 });
  const { users, hasMore } = await suggestPeople(db, null, 0, 12);
  expect(users).toHaveLength(12);
  expect(hasMore).toBe(true);
  const end = await suggestPeople(db, null, 36, 12);
  expect(end.users).toHaveLength(4);
  expect(end.hasMore).toBe(false);
  expect(userQueries).toHaveLength(1);
});
