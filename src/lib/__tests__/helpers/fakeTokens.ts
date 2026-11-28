/** An in-memory `Tokens` collection: just what the session code and the devices endpoint use. */

export type FakeToken = { _id: { toString(): string }; token: string; userId: string; deviceInfo?: unknown; createdAt?: string };

export function createFakeTokens(initial: FakeToken[] = []) {
  const rows: FakeToken[] = [...initial];
  const same = (a: unknown, b: unknown) => String(a) === String(b);
  const matches = (row: FakeToken, filter: Record<string, unknown>) =>
    Object.entries(filter).every(([key, want]) => {
      const have = (row as Record<string, unknown>)[key];
      if (want && typeof want === "object" && "$ne" in (want as object)) return !same(have, (want as { $ne: unknown }).$ne);
      if (want && typeof want === "object" && !(want as { _isId?: boolean })._isId && !("toString" in (want as object) && String(want) !== "[object Object]")) return false;
      return same(have, want);
    });
  const collection = {
    createIndex: jest.fn(async () => "ok"),
    findOne: jest.fn(async (filter: Record<string, unknown>) => rows.find((r) => matches(r, filter)) ?? null),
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
      sort: () => ({ toArray: async () => rows.filter((r) => matches(r, filter)) }),
    })),
  };
  return { rows, collection };
}
