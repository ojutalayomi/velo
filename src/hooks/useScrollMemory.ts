"use client";

import { type RefObject, useEffect, useLayoutEffect } from "react";

/** Where each screen was scrolled to. In memory: a reload starts at the top, a visit back does not. */
const positions = new Map<string, number>();

export const clearScrollMemory = () => positions.clear();

/**
 * Remembers how far a page's own scroll container was scrolled, and puts it back (before paint, so
 * nothing jumps) when the page is opened again or `key` changes, as with tabs that share one
 * container. Next only restores the window's scroll, and these pages scroll inside a box.
 *
 * `ready` is false until the content is there: a shorter page can't be scrolled that far, and the
 * browser's own clamping must not be saved over the real position.
 */
export function useScrollMemory(ref: RefObject<HTMLElement | null>, key: string, ready: boolean) {
  useLayoutEffect(() => {
    if (ready && ref.current) ref.current.scrollTop = positions.get(key) ?? 0;
  }, [ref, key, ready]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !ready) return;
    const save = () => positions.set(key, el.scrollTop);
    el.addEventListener("scroll", save, { passive: true });
    return () => el.removeEventListener("scroll", save);
  }, [ref, key, ready]);
}
