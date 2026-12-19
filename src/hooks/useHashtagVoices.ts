"use client";
import { useEffect, useState } from "react";

import type { SidebarPerson } from "@/components/SidebarPeople";
import { axiosApi } from "@/lib/api";

type TagPost = { UserId?: string; Username?: string; DisplayPicture?: string; IsFollowing?: boolean };

/** The people with the most posts in a hashtag, from the posts the hashtag page already reads. */
export function voicesFromPosts(posts: TagPost[], tag: string, selfId: string, count = 5): SidebarPerson[] {
  const byAuthor = new Map<string, SidebarPerson & { n: number }>();
  for (const post of posts) {
    if (!post.UserId || !post.Username || post.UserId === selfId || post.IsFollowing) continue;
    const found = byAuthor.get(post.UserId);
    if (found) found.n += 1;
    else byAuthor.set(post.UserId, { _id: post.UserId, username: post.Username, displayPicture: post.DisplayPicture, n: 1 });
  }
  return [...byAuthor.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, count)
    .map(({ n, ...person }) => ({ ...person, note: `${n} ${n === 1 ? "post" : "posts"} in #${tag}` }));
}

export function useHashtagVoices(tag: string, selfId: string | undefined) {
  const [state, setState] = useState<{ key: string; people: SidebarPerson[] } | null>(null);
  const key = `${tag}|${selfId ?? ""}`;

  useEffect(() => {
    if (!selfId || !tag) return;
    let cancelled = false;
    axiosApi("/api")
      .get(`/hashtag/${encodeURIComponent(tag)}?limit=30`)
      .then((res) => {
        const posts = ((res.data as { data?: TagPost[] })?.data ?? []) as TagPost[];
        if (!cancelled) setState({ key, people: voicesFromPosts(posts, tag, String(selfId)) });
      })
      .catch(() => {
        if (!cancelled) setState({ key, people: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [tag, selfId, key]);

  return { people: state?.key === key ? state.people : [], loading: !!selfId && state?.key !== key };
}
