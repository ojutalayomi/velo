/** @jest-environment node */
import { ensureStatusIndexes, STATUS_TTL_GRACE_SECONDS } from "@/lib/statusServer";

function fakeDb(ttlError?: { code: number }) {
  const createIndex = jest.fn(async (key: Record<string, number>, options?: { expireAfterSeconds?: number }) => {
    if (ttlError && options?.expireAfterSeconds !== undefined) throw ttlError;
    return "ok";
  });
  const command = jest.fn(async () => ({ ok: 1 }));
  const coll = { createIndex, updateMany: jest.fn(async () => ({})), collectionName: "Statuses" };
  const db = { statuses: () => coll, statusViewers: () => coll, statusLikes: () => coll, getDb: async () => ({ command }) };
  return { db: db as never, createIndex, command };
}

it("keeps finished statuses for a day before the database drops them", async () => {
  expect(STATUS_TTL_GRACE_SECONDS).toBe(86400);
  const { db, createIndex, command } = fakeDb();
  await ensureStatusIndexes(db);
  expect(createIndex).toHaveBeenCalledWith({ expiresAtDate: 1 }, { expireAfterSeconds: STATUS_TTL_GRACE_SECONDS });
  expect(command).not.toHaveBeenCalled();
});

it("changes the old immediate-expiry index in place", async () => {
  const { db, command } = fakeDb({ code: 85 });
  await ensureStatusIndexes(db);
  expect(command).toHaveBeenCalledWith({
    collMod: "Statuses",
    index: { keyPattern: { expiresAtDate: 1 }, expireAfterSeconds: STATUS_TTL_GRACE_SECONDS },
  });
});

it("does not hide other index errors", async () => {
  const { db } = fakeDb({ code: 13 });
  await expect(ensureStatusIndexes(db)).rejects.toMatchObject({ code: 13 });
});
