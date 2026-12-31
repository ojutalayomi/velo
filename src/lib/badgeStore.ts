"use client";
import { useEffect, useSyncExternalStore } from "react";

import { MAX_BADGE_IDS } from "@/lib/verificationBadges";

/*
 * Which badge each verified person has. Names are shown from many sources (posts, chats, old
 * notifications...) that only say *whether* someone is verified, so the badge itself is looked up
 * here: everyone on the screen in one request, kept for a while, and remembered on the device so the
 * right badge is there at once next time. Until it is known the usual tick shows.
 */
const FRESH_MS = 10 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const WAIT_MS = 50;
const STORAGE_KEY = "velo:badges";
const MAX_REMEMBERED = 300;

let known: Map<string, string> | null = null;
const freshUntil = new Map<string, number>();
const wanted = new Set<string>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

function badges(): Map<string, string> {
  if (known) return known;
  known = new Map();
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    for (const [id, badge] of Object.entries(saved ?? {})) if (typeof badge === "string") known.set(id, badge);
  } catch {
    // Blocked or damaged storage: start empty.
  }
  return known;
}

function remember() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries([...badges()].slice(-MAX_REMEMBERED))));
  } catch {
    // Only a convenience.
  }
}

async function load(ids: string[]) {
  let until = Date.now() + RETRY_MS;
  try {
    const res = await fetch(`/api/badges?ids=${ids.join(",")}`);
    if (!res.ok) return;
    const found = ((await res.json()) as { data?: Record<string, string> }).data;
    if (!found) return;
    until = Date.now() + FRESH_MS;
    const map = badges();
    let changed = false;
    for (const id of ids) {
      const badge = found[id];
      if (map.get(id) === badge) continue;
      changed = true;
      map.delete(id); // put back at the end: the oldest are forgotten first
      if (badge) map.set(id, badge);
    }
    if (!changed) return;
    remember();
    listeners.forEach((tell) => tell());
  } catch {
    // Offline: what is known stays.
  } finally {
    for (const id of ids) freshUntil.set(id, until);
  }
}

function want(id: string) {
  if (wanted.has(id) || (freshUntil.get(id) ?? 0) > Date.now()) return;
  freshUntil.set(id, Date.now() + RETRY_MS); // asked for: don't ask twice
  wanted.add(id);
  timer ??= setTimeout(() => {
    timer = null;
    const ids = [...wanted];
    wanted.clear();
    for (let i = 0; i < ids.length; i += MAX_BADGE_IDS) void load(ids.slice(i, i + MAX_BADGE_IDS));
  }, WAIT_MS);
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

/** The badge of a verified person, or undefined for the usual tick. */
export function useBadge(userId: string | undefined): string | undefined {
  const id = userId && /^[a-f\d]{24}$/i.test(userId) ? userId : undefined;
  useEffect(() => {
    if (id) want(id);
  }, [id]);
  return useSyncExternalStore(subscribe, () => (id ? badges().get(id) : undefined), () => undefined);
}
