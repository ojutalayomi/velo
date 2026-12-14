import {
  chatLockStorageKey,
  isUnlockExpired,
  parseLockedChats,
  withChatLocked,
} from "@/lib/chatLock";

/**
 * Which chats are locked on this device and which are open right now. A tiny external store so
 * the chat list, the chat page and the settings page agree without prop drilling.
 * "Open" lives in memory only: a reload locks everything again.
 */

type Listener = () => void;
const listeners = new Set<Listener>();
let userId = "";
let locked: string[] = [];
const openSince = new Map<string, number>(); // chatId -> last activity time
let version = 0;

function emit() {
  version += 1;
  listeners.forEach((listener) => listener());
}

function load(next: string) {
  userId = next;
  openSince.clear();
  try {
    locked = next ? parseLockedChats(localStorage.getItem(chatLockStorageKey(next))) : [];
  } catch {
    locked = [];
  }
}

/** Call with the signed-in user's id; switching users forgets who was unlocked. */
export function setChatLockUser(next: string) {
  if (next === userId) return;
  load(next);
  emit();
}

export const subscribeChatLock = (listener: Listener) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Changes whenever anything does; use as a useSyncExternalStore snapshot. */
export const chatLockVersion = () => version;

export const isChatLockEnabled = (chatId: string) => locked.includes(chatId);

/** Locked and not currently opened. */
export const isChatLocked = (chatId: string) => locked.includes(chatId) && !openSince.has(chatId);

export function setChatLockEnabled(chatId: string, enabled: boolean) {
  locked = withChatLocked(locked, chatId, enabled);
  if (!enabled) openSince.delete(chatId);
  try {
    if (userId) localStorage.setItem(chatLockStorageKey(userId), JSON.stringify(locked));
  } catch {
    /* not remembered */
  }
  emit();
}

/** Turning the lock on leaves the chat open for now, so the person isn't thrown out of it. */
export function openChat(chatId: string, now = Date.now()) {
  openSince.set(chatId, now);
  emit();
}

export function lockChat(chatId: string) {
  if (openSince.delete(chatId)) emit();
}

/** Record activity in an open chat (typing, tapping, scrolling). */
export function touchChat(chatId: string, now = Date.now()) {
  if (openSince.has(chatId)) openSince.set(chatId, now);
}

/** Lock every open chat that has been idle too long. Returns true if any locked. */
export function lockIdleChats(now = Date.now()): boolean {
  let changed = false;
  for (const [chatId, at] of [...openSince]) {
    if (isUnlockExpired(at, now)) {
      openSince.delete(chatId);
      changed = true;
    }
  }
  if (changed) emit();
  return changed;
}

/** For tests. */
export function resetChatLockStore() {
  userId = "";
  locked = [];
  openSince.clear();
  version = 0;
  listeners.clear();
}
