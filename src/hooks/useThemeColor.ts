"use client";

import { useEffect } from "react";

/**
 * Sets the browser's `theme-color` (the Android status bar, and the navigation bar where the browser
 * follows it) while the calling component is mounted, then puts the previous value back.
 *
 * Several callers can be active at once (the app's light/dark colour, with a full-screen viewer on
 * top), so the colours form a stack: the highest `priority` wins, the most recent wins a tie, and
 * the page's own colour returns only when the last one goes away. The theme itself uses priority 0
 * and a full-screen screen uses 1.
 */

const SELECTOR = 'meta[name="theme-color"]:not([media])';

type Entry = { color: string; priority: number };

const entries: Entry[] = [];
let saved: { meta: HTMLMetaElement; content: string | null; created: boolean } | null = null;

function topColor(): string | null {
  let top: Entry | null = null;
  for (const entry of entries) {
    if (!top || entry.priority >= top.priority) top = entry;
  }
  return top ? top.color : null;
}

function apply(): void {
  if (typeof document === "undefined") return;
  const color = topColor();

  if (color === null) {
    // Nothing is asking any more: put back what was there before.
    if (saved) {
      if (saved.created) saved.meta.remove();
      else if (saved.content === null) saved.meta.removeAttribute("content");
      else saved.meta.setAttribute("content", saved.content);
      saved = null;
    }
    return;
  }

  if (!saved) {
    let meta = document.head.querySelector<HTMLMetaElement>(SELECTOR);
    const created = !meta;
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.appendChild(meta);
    }
    saved = { meta, content: created ? null : meta.getAttribute("content"), created };
  }
  if (saved.meta.getAttribute("content") !== color) saved.meta.setAttribute("content", color);
}

export function useThemeColor(color: string, priority = 0): void {
  useEffect(() => {
    const entry: Entry = { color, priority };
    entries.push(entry);
    apply();
    return () => {
      const at = entries.indexOf(entry);
      if (at !== -1) entries.splice(at, 1);
      apply();
    };
  }, [color, priority]);
}
