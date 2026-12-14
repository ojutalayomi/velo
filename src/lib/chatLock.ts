/**
 * Chat lock rules (pure, so they can be tested). The lock is a privacy screen for one device:
 * which chats are locked is kept in this browser only, and opening one asks for a passkey.
 */

/** A chat unlocked this long ago, with no activity since, locks again. */
export const CHAT_LOCK_IDLE_MS = 5 * 60 * 1000;

export const chatLockStorageKey = (userId: string) => `velo:locked-chats:${userId}`;

/** Read the saved list defensively: anything that isn't a list of ids is ignored. */
export function parseLockedChats(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id): id is string => typeof id === "string" && id.length > 0))];
  } catch {
    return [];
  }
}

export function withChatLocked(ids: string[], chatId: string, locked: boolean): string[] {
  const rest = ids.filter((id) => id !== chatId);
  return locked ? [...rest, chatId] : rest;
}

/** True when an unlocked chat has been left alone for too long. */
export function isUnlockExpired(lastActiveAt: number, now: number, idleMs = CHAT_LOCK_IDLE_MS): boolean {
  return now - lastActiveAt >= idleMs;
}

/** What the chat list shows in place of the latest message. */
export const LOCKED_PREVIEW = "Locked chat";
