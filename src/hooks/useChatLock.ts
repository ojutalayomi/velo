"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { useUser } from "@/app/providers/UserProvider";
import {
  chatLockVersion,
  isChatLocked,
  isChatLockEnabled,
  lockChat,
  lockIdleChats,
  setChatLockUser,
  subscribeChatLock,
  touchChat,
} from "@/lib/chatLockStore";
import { listPasskeys } from "@/lib/passkey-client";

/** Tell the store whose locks to use. Safe to call from many components. */
function useChatLockUser() {
  const { userdata } = useUser();
  useEffect(() => {
    setChatLockUser(userdata?._id ?? "");
  }, [userdata?._id]);
}

/** Whether a chat has the lock turned on, and whether it is shut right now. */
export function useChatLockState(chatId: string | undefined) {
  useChatLockUser();
  useSyncExternalStore(subscribeChatLock, chatLockVersion, () => 0);
  return {
    enabled: !!chatId && isChatLockEnabled(chatId),
    locked: !!chatId && isChatLocked(chatId),
  };
}

/**
 * Keeps an opened chat open only while it is in use: it locks again after five minutes without
 * any activity, and as soon as the person leaves the chat.
 */
export function useChatLockSession(chatId: string | undefined, enabled: boolean) {
  useEffect(() => {
    if (!chatId || !enabled) return;
    const touch = () => touchChat(chatId);
    const check = () => void lockIdleChats();
    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    events.forEach((name) => window.addEventListener(name, touch, { passive: true, capture: true }));
    // A hidden tab's timers are slowed down, so check again the moment it comes back.
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, 15000);
    return () => {
      events.forEach((name) => window.removeEventListener(name, touch, { capture: true }));
      document.removeEventListener("visibilitychange", check);
      window.clearInterval(timer);
      lockChat(chatId); // leaving the chat locks it
    };
  }, [chatId, enabled]);
}

/** Whether the person has a passkey (null while checking). The lock needs one. */
export function usePasskeyAvailable(): boolean | null {
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    void listPasskeys().then((result) => {
      if (!cancelled) setAvailable(result.success ? (result.passkeys?.length ?? 0) > 0 : false);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return available;
}
