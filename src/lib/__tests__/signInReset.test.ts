const resetChatPersistence = jest.fn();
const clearSocketToken = jest.fn();
const clearCachedUser = jest.fn();
const clearChatCache = jest.fn();

jest.mock("@/redux/chatPersistence", () => ({ resetChatPersistence: () => resetChatPersistence() }));
jest.mock("@/lib/socketToken", () => ({ clearSocketToken: () => clearSocketToken() }));
jest.mock("@/lib/userCache", () => ({ clearCachedUser: () => clearCachedUser() }));
jest.mock("@/lib/chatCache", () => ({ clearChatCache: () => clearChatCache() }));

import { resetForSignIn } from "@/lib/signInReset";

beforeEach(() => {
  jest.clearAllMocks();
  clearChatCache.mockResolvedValue(undefined);
});

describe("resetForSignIn", () => {
  it("forgets the last session's chats, token and saved profile", async () => {
    await resetForSignIn();
    expect(resetChatPersistence).toHaveBeenCalledTimes(1);
    expect(clearSocketToken).toHaveBeenCalledTimes(1);
    expect(clearCachedUser).toHaveBeenCalledTimes(1);
    expect(clearChatCache).toHaveBeenCalledTimes(1);
  });

  it("stops the live writer before the cache is emptied", async () => {
    const order: string[] = [];
    resetChatPersistence.mockImplementation(() => order.push("writer"));
    clearChatCache.mockImplementation(async () => void order.push("cache"));
    await resetForSignIn();
    expect(order).toEqual(["writer", "cache"]);
  });

  it("does not refuse a sign-in because the cache cannot be wiped", async () => {
    clearChatCache.mockRejectedValue(new Error("blocked"));
    await expect(resetForSignIn()).resolves.toBeUndefined();
  });

  it("does not wait forever on storage that never answers", async () => {
    jest.useFakeTimers();
    try {
      clearChatCache.mockReturnValue(new Promise(() => {}));
      const done = resetForSignIn();
      await jest.advanceTimersByTimeAsync(2000);
      await expect(done).resolves.toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });
});
