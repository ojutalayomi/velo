/** @jest-environment node */
import { ObjectId } from "mongodb";

import { isStalePendingSignup, PENDING_SIGNUP_TTL_MS, purgePendingSignup } from "../pendingSignups";

const deleteChatCompletely = jest.fn();
jest.mock("@/lib/chatDeletion", () => ({ deleteChatCompletely: (...a: unknown[]) => deleteChatCompletely(...a) }));

const NOW = Date.parse("2026-11-29T12:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe("isStalePendingSignup", () => {
  it("is true only for an unconfirmed sign-up older than the limit", () => {
    expect(isStalePendingSignup({ isEmailConfirmed: false, time: ago(PENDING_SIGNUP_TTL_MS + 1000) }, NOW)).toBe(true);
    expect(isStalePendingSignup({ isEmailConfirmed: false, time: ago(PENDING_SIGNUP_TTL_MS - 1000) }, NOW)).toBe(false);
  });
  it("is false for confirmed accounts and for ones from before the flag existed", () => {
    expect(isStalePendingSignup({ isEmailConfirmed: true, time: ago(1e12) }, NOW)).toBe(false);
    expect(isStalePendingSignup({ time: ago(1e12) }, NOW)).toBe(false);
  });
  it("is false when the creation time cannot be read", () => {
    expect(isStalePendingSignup({ isEmailConfirmed: false }, NOW)).toBe(false);
    expect(isStalePendingSignup({ isEmailConfirmed: false, time: "yesterday-ish" }, NOW)).toBe(false);
  });
});

describe("purgePendingSignup", () => {
  const id = new ObjectId();
  const make = (deleted: number) => {
    const deleteOne = jest.fn(async () => ({ deletedCount: deleted }));
    const find = jest.fn(() => ({ toArray: async () => [{ chatId: "chat-1" }] }));
    return { deleteOne, find, db: { users: () => ({ deleteOne }), chatParticipants: () => ({ find }) } as never };
  };
  beforeEach(() => deleteChatCompletely.mockReset());

  it("removes the account only while it is still unconfirmed, and its personal chat", async () => {
    const { deleteOne, find, db } = make(1);
    expect(await purgePendingSignup(db, { _id: id })).toBe(true);
    expect(deleteOne).toHaveBeenCalledWith({ _id: id, isEmailConfirmed: false });
    expect(find).toHaveBeenCalledWith({ userId: String(id), chatType: "Personal" }, expect.anything());
    expect(deleteChatCompletely).toHaveBeenCalledWith(db, "chat-1");
  });

  it("does nothing more when the account was confirmed in the meantime", async () => {
    const { db } = make(0);
    expect(await purgePendingSignup(db, { _id: id })).toBe(false);
    expect(deleteChatCompletely).not.toHaveBeenCalled();
  });
});
