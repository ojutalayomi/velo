import { hashSecret } from "@/lib/accountTokens";

/** An in-memory `Tokens` collection: just what the session code and the devices endpoint use. */

export type FakeToken = {
  _id: { toString(): string };
  userId: string;
  token?: string;
  tokenHash?: string;
  deviceInfo?: unknown;
  createdAt?: string;
  lastActiveAt?: string;
  actorId?: string;
  parentHash?: string;
};

/** A row as the app stores it now: only the hash of the token. */
export const hashedRow = (n: number, token: string, userId: string): FakeToken => ({
  _id: { toString: () => String(n) },
  userId,
  tokenHash: hashSecret(token),
});

/** A row from before hashing: the raw token. */
export const legacyRow = (n: number, token: string, userId: string): FakeToken => ({
  _id: { toString: () => String(n) },
  userId,
  token,
});

export function createFakeTokens(initial: FakeToken[] = []) {
  const rows: FakeToken[] = [...initial];
  const same = (a: unknown, b: unknown) => String(a) === String(b);
  const matches = (row: FakeToken, filter: Record<string, unknown>): boolean =>
    Object.entries(filter).every(([key, want]) => {
      if (key === "$and") return (want as Record<string, unknown>[]).every((f) => matches(row, f));
      if (key === "$or") return (want as Record<string, unknown>[]).some((f) => matches(row, f));
      const have = (row as Record<string, unknown>)[key];
      if (want && typeof want === "object" && "$exists" in (want as object)) return (have !== undefined) === (want as { $exists: boolean }).$exists;
      if (want && typeof want === "object" && "$in" in (want as object)) return (want as { $in: unknown[] }).$in.some((w) => have !== undefined && same(have, w));
      if (want && typeof want === "object" && "$ne" in (want as object)) return !same(have, (want as { $ne: unknown }).$ne);
      if (want && typeof want === "object" && !(String(want) !== "[object Object]")) return false; // an operator we do not model
      return have !== undefined && same(have, want);
    });
  const apply = (row: FakeToken, update: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> }) => {
    Object.assign(row, update.$set ?? {});
    for (const key of Object.keys(update.$unset ?? {})) delete (row as Record<string, unknown>)[key];
  };
  const collection = {
    createIndex: jest.fn(async () => "ok"),
    findOne: jest.fn(async (filter: Record<string, unknown>) => rows.find((r) => matches(r, filter)) ?? null),
    updateOne: jest.fn(async (filter: Record<string, unknown>, update: never) => {
      const row = rows.find((r) => matches(r, filter));
      if (row) apply(row, update);
      return { modifiedCount: row ? 1 : 0 };
    }),
    deleteOne: jest.fn(async (filter: Record<string, unknown>) => {
      const i = rows.findIndex((r) => matches(r, filter));
      if (i >= 0) rows.splice(i, 1);
      return { deletedCount: i >= 0 ? 1 : 0 };
    }),
    deleteMany: jest.fn(async (filter: Record<string, unknown>) => {
      let deletedCount = 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        if (matches(rows[i], filter)) {
          rows.splice(i, 1);
          deletedCount++;
        }
      }
      return { deletedCount };
    }),
    find: jest.fn((filter: Record<string, unknown>) => ({
      toArray: async () => rows.filter((r) => matches(r, filter)),
      sort: () => ({ toArray: async () => rows.filter((r) => matches(r, filter)) }),
    })),
  };
  return { rows, collection };
}
