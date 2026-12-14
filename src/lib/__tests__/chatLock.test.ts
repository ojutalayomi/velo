import {
  CHAT_LOCK_IDLE_MS,
  chatLockStorageKey,
  isUnlockExpired,
  parseLockedChats,
  withChatLocked,
} from "../chatLock";
import {
  isChatLocked,
  isChatLockEnabled,
  lockChat,
  lockIdleChats,
  openChat,
  resetChatLockStore,
  setChatLockEnabled,
  setChatLockUser,
  touchChat,
} from "../chatLockStore";

describe("chat lock rules", () => {
  it("parses saved ids defensively", () => {
    expect(parseLockedChats(null)).toEqual([]);
    expect(parseLockedChats("nope")).toEqual([]);
    expect(parseLockedChats('{"a":1}')).toEqual([]);
    expect(parseLockedChats('["a","a",3,"","b"]')).toEqual(["a", "b"]);
  });

  it("adds and removes without duplicates", () => {
    expect(withChatLocked(["a"], "b", true)).toEqual(["a", "b"]);
    expect(withChatLocked(["a", "b"], "b", true)).toEqual(["a", "b"]);
    expect(withChatLocked(["a", "b"], "a", false)).toEqual(["b"]);
  });

  it("expires after five minutes idle", () => {
    expect(CHAT_LOCK_IDLE_MS).toBe(300000);
    expect(isUnlockExpired(0, CHAT_LOCK_IDLE_MS - 1)).toBe(false);
    expect(isUnlockExpired(0, CHAT_LOCK_IDLE_MS)).toBe(true);
  });
});

describe("chat lock store", () => {
  beforeEach(() => {
    localStorage.clear();
    resetChatLockStore();
    setChatLockUser("u1");
  });

  it("is per user and remembered", () => {
    setChatLockEnabled("c1", true);
    expect(localStorage.getItem(chatLockStorageKey("u1"))).toBe('["c1"]');
    setChatLockUser("u2");
    expect(isChatLockEnabled("c1")).toBe(false);
    setChatLockUser("u1");
    expect(isChatLockEnabled("c1")).toBe(true);
  });

  it("is locked until opened, and locks again when closed", () => {
    setChatLockEnabled("c1", true);
    openChat("c1");
    expect(isChatLocked("c1")).toBe(false);
    lockChat("c1");
    expect(isChatLocked("c1")).toBe(true);
  });

  it("locks an idle chat but not one that saw activity", () => {
    setChatLockEnabled("c1", true);
    setChatLockEnabled("c2", true);
    openChat("c1", 0);
    openChat("c2", 0);
    touchChat("c2", CHAT_LOCK_IDLE_MS - 1000);
    expect(lockIdleChats(CHAT_LOCK_IDLE_MS + 1000)).toBe(true);
    expect(isChatLocked("c1")).toBe(true);
    expect(isChatLocked("c2")).toBe(false);
  });

  it("a chat without a lock is never locked", () => {
    expect(isChatLocked("c9")).toBe(false);
  });

  it("switching user forgets who was unlocked", () => {
    setChatLockEnabled("c1", true);
    openChat("c1");
    setChatLockUser("u2");
    setChatLockUser("u1");
    expect(isChatLocked("c1")).toBe(true);
  });
});
