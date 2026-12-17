"use client";

import React, {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { useSelector } from "react-redux";

import { useThemeColor } from "@/hooks/useThemeColor";

import {
  applyTheme,
  isTheme,
  readStoredTheme,
  readTheme,
  resolveTheme,
  subscribeSystemTheme,
  subscribeTheme,
  systemPrefersDark,
  type Theme,
  writeTheme,
} from "@/lib/themeStore";
import { patchCachedUser } from "@/lib/userCache";
import { useAppDispatch } from "@/redux/hooks";
import { RootState } from "@/redux/store";
import { updateUserData } from "@/redux/userSlice";

export type { Theme };

export interface ThemeContextType {
  /** The choice: light, dark or system. */
  theme: Theme;
  /** What is on screen: never "system". Use this to pick colours for third-party widgets. */
  resolvedTheme: "light" | "dark";
  /** Applies at once, remembers it on this device and, when signed in, on the account. */
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const syncedKey = (userId: string) => `velo:theme-synced:${userId}`;

async function saveToAccount(theme: Theme): Promise<boolean> {
  try {
    const res = await fetch("/api/user/update", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ theme }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const ThemeProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const dispatch = useAppDispatch();
  const userId = useSelector((s: RootState) => s.user.userdata._id);
  const accountTheme = useSelector((s: RootState) => s.user.userdata.theme);

  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "system" as Theme);
  const systemDark = useSyncExternalStore(subscribeSystemTheme, systemPrefersDark, () => false);
  const resolvedTheme = resolveTheme(theme, systemDark);
  // The status bar follows the theme: the page is white in light mode and black in dark mode.
  useThemeColor(resolvedTheme === "dark" ? "#000000" : "#ffffff");

  // Reads the device itself rather than the values above: while hydrating those are the server's
  // guesses, and applying them would undo the class the inline script in the layout already set.
  useEffect(() => {
    applyTheme(resolveTheme(readTheme(), systemPrefersDark()));
  }, [theme, systemDark]);

  const persist = useCallback(
    async (next: Theme) => {
      if (!userId) return;
      if (await saveToAccount(next)) {
        dispatch(updateUserData({ theme: next } as Parameters<typeof updateUserData>[0]));
        patchCachedUser({ theme: next });
      }
    },
    [dispatch, userId]
  );

  const setTheme = useCallback(
    (next: Theme) => {
      writeTheme(next);
      void persist(next);
    },
    [persist]
  );

  // The account decides. A device that has never synced with this account and already holds a
  // choice (made before themes were saved) hands it to the account instead, once.
  useEffect(() => {
    if (!userId) return;
    const local = readStoredTheme();
    let synced = false;
    try {
      synced = localStorage.getItem(syncedKey(userId)) === "1";
      localStorage.setItem(syncedKey(userId), "1");
    } catch {
      // Storage blocked: treat the account as the source of truth.
      synced = true;
    }
    if (!synced && local && local !== accountTheme) {
      void persist(local);
    } else if (isTheme(accountTheme)) {
      if (accountTheme !== local) writeTheme(accountTheme);
      patchCachedUser({ theme: accountTheme });
    }
  }, [userId, accountTheme, persist]);

  const toggle = useCallback(() => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  }, [resolvedTheme, setTheme]);
  useHotkeys("cmd+m", toggle);
  useHotkeys("ctrl+m", toggle);

  const value = useMemo(
    () => ({ theme, resolvedTheme, setTheme }),
    [theme, resolvedTheme, setTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};
export default ThemeProvider;

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
};
