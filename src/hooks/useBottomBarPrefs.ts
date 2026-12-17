"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useSelector } from "react-redux";

import {
  type BottomBarPrefs,
  DEFAULT_BOTTOM_BAR,
  isBottomBarPrefs,
  readBottomBarPrefs,
  readStoredBottomBar,
  subscribeBottomBarPrefs,
  writeBottomBarPrefs,
} from "@/lib/bottomBarStore";
import { patchCachedUser } from "@/lib/userCache";
import { useAppDispatch } from "@/redux/hooks";
import { RootState } from "@/redux/store";
import { updateUserData } from "@/redux/userSlice";

const syncedKey = (userId: string) => `velo:bottom-bar-synced:${userId}`;
/** Set when a choice could not be saved to the account (offline), so it is retried on the next load. */
const pendingKey = (userId: string) => `velo:bottom-bar-pending:${userId}`;

function setPending(userId: string, on: boolean) {
  try {
    if (on) localStorage.setItem(pendingKey(userId), "1");
    else localStorage.removeItem(pendingKey(userId));
  } catch {
    // best-effort
  }
}

async function saveToAccount(prefs: BottomBarPrefs): Promise<boolean> {
  try {
    const res = await fetch("/api/user/update", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bottomBar: prefs }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** The chosen bottom bar, and a setter that applies at once, then saves to the account if signed in. */
export function useBottomBarPrefs() {
  const dispatch = useAppDispatch();
  const userId = useSelector((s: RootState) => s.user.userdata._id);

  const prefs = useSyncExternalStore(subscribeBottomBarPrefs, readBottomBarPrefs, () => DEFAULT_BOTTOM_BAR);

  const setPrefs = useCallback(
    (next: BottomBarPrefs) => {
      writeBottomBarPrefs(next);
      if (!userId) return;
      void saveToAccount(next).then((ok) => {
        setPending(userId, !ok);
        if (!ok) return;
        dispatch(updateUserData({ bottomBar: next } as Parameters<typeof updateUserData>[0]));
        patchCachedUser({ bottomBar: next });
      });
    },
    [dispatch, userId]
  );

  return { prefs, setPrefs };
}

/**
 * Keeps this device and the account in step; mount it once (the bar does). The account decides. A
 * device that never synced with this account and already holds a choice hands it to the account, once.
 */
export function useBottomBarAccountSync() {
  const dispatch = useAppDispatch();
  const userId = useSelector((s: RootState) => s.user.userdata._id);
  const account = useSelector((s: RootState) => s.user.userdata.bottomBar);

  useEffect(() => {
    if (!userId) return;
    const local = readStoredBottomBar();
    let synced = false;
    let pending = false;
    try {
      pending = localStorage.getItem(pendingKey(userId)) === "1";
      synced = localStorage.getItem(syncedKey(userId)) === "1";
      localStorage.setItem(syncedKey(userId), "1");
    } catch {
      // Storage blocked: treat the account as the source of truth.
      synced = true;
    }
    const differs = !!local && (!account || local.style !== account.style || local.labels !== account.labels);
    if ((!synced || pending) && differs && local) {
      void saveToAccount(local).then((ok) => {
        setPending(userId, !ok);
        if (!ok) return;
        dispatch(updateUserData({ bottomBar: local } as Parameters<typeof updateUserData>[0]));
        patchCachedUser({ bottomBar: local });
      });
    } else if (isBottomBarPrefs(account)) {
      if (!local || local.style !== account.style || local.labels !== account.labels) {
        writeBottomBarPrefs(account);
      }
      patchCachedUser({ bottomBar: account });
    }
  }, [userId, account, dispatch]);
}
