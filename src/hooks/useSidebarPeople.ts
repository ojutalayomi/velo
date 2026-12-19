"use client";
import { useEffect, useState } from "react";

import type { SidebarPerson } from "@/components/SidebarPeople";
import { axiosApi } from "@/lib/api";
import type { SocialMediaUser } from "@/lib/class/User";
import { loadFeed, saveFeed } from "@/lib/feedCache";

const SHOWN = 5;

const toPerson = (user: SocialMediaUser): SidebarPerson => ({
  _id: String(user._id),
  username: user.username,
  displayPicture: user.displayPicture,
  isPrivate: user.isPrivate,
});

/** A fresh few of the fetched people each time, so the list is not the same on every visit. */
export function pickPeople<T>(rows: T[], count: number, random: () => number = Math.random): T[] {
  const copy = [...rows];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

/**
 * People to follow: never the signed-in user, never someone already followed, and never
 * `excludeUsername` (the profile being looked at). Works from the last saved list when offline.
 */
export function useSidebarPeople(userId: string | undefined, excludeUsername?: string) {
  const [state, setState] = useState<{ key: string; people: SidebarPerson[] } | null>(null);
  const key = `${userId ?? ""}|${excludeUsername ?? ""}`;

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const keep = (rows: SocialMediaUser[]) =>
      pickPeople(
        rows.filter(
          (row) =>
            row.isFollowing === false &&
            String(row._id) !== String(userId) &&
            row.username?.toLowerCase() !== excludeUsername?.toLowerCase()
        ),
        SHOWN
      ).map(toPerson);
    axiosApi("/api")
      .get("/explore/people?limit=12")
      .then((res) => {
        const rows = ((res.data as { data?: SocialMediaUser[] })?.data ?? []) as SocialMediaUser[];
        void saveFeed("suggestions", userId, rows, { skip: 0, limit: rows.length, hasMore: false });
        if (!cancelled) setState({ key, people: keep(rows) });
      })
      .catch(async () => {
        const saved = await loadFeed<SocialMediaUser>("suggestions", userId);
        if (!cancelled) setState({ key, people: saved ? keep(saved.data) : [] });
      });
    return () => {
      cancelled = true;
    };
  }, [userId, excludeUsername, key]);

  return { people: state?.key === key ? state.people : [], loading: !userId || state?.key !== key };
}
