/**
 * Which bottom bar the user picked on phones (`classic | pill | floating | indicator`) and whether
 * it shows labels. Kept in localStorage so it applies at once on this device; `useBottomBarPrefs`
 * keeps the account's copy (`Users.bottomBar`) in step. External store: React reads it with
 * `useSyncExternalStore`, and other tabs follow through the `storage` event.
 */

export type BottomBarStyle = "classic" | "pill" | "floating" | "indicator";

export type BottomBarPrefs = { style: BottomBarStyle; labels: boolean };

export const BOTTOM_BAR_KEY = "velo:bottom-bar";
const EVENT = "velo:bottom-bar";

export const DEFAULT_BOTTOM_BAR: BottomBarPrefs = { style: "classic", labels: false };

export const BOTTOM_BAR_STYLES: { value: BottomBarStyle; label: string; description: string }[] = [
  { value: "classic", label: "Classic", description: "Icons in a simple bar" },
  { value: "pill", label: "Pill", description: "The active tab grows into a pill" },
  { value: "floating", label: "Floating", description: "A rounded bar above the edge" },
  { value: "indicator", label: "Indicator", description: "A line marks the active tab" },
];

export function isBottomBarStyle(value: unknown): value is BottomBarStyle {
  return value === "classic" || value === "pill" || value === "floating" || value === "indicator";
}

/** Strict check, for the API: a style and a boolean, nothing else. */
export function isBottomBarPrefs(value: unknown): value is BottomBarPrefs {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return isBottomBarStyle(v.style) && typeof v.labels === "boolean";
}

/** Forgiving read: anything unusable falls back to the default, a half-valid value keeps its good part. */
export function parseBottomBarPrefs(raw: unknown): BottomBarPrefs {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return DEFAULT_BOTTOM_BAR;
    }
  }
  if (!value || typeof value !== "object") return DEFAULT_BOTTOM_BAR;
  const v = value as Record<string, unknown>;
  return {
    style: isBottomBarStyle(v.style) ? v.style : DEFAULT_BOTTOM_BAR.style,
    labels: typeof v.labels === "boolean" ? v.labels : DEFAULT_BOTTOM_BAR.labels,
  };
}

/** The saved choice, or null when this device never chose one. */
export function readStoredBottomBar(): BottomBarPrefs | null {
  try {
    const raw = localStorage.getItem(BOTTOM_BAR_KEY);
    return raw ? parseBottomBarPrefs(raw) : null;
  } catch {
    return null;
  }
}

// useSyncExternalStore needs the same object back until the value really changes.
let snapshot: BottomBarPrefs = DEFAULT_BOTTOM_BAR;

function same(a: BottomBarPrefs, b: BottomBarPrefs): boolean {
  return a.style === b.style && a.labels === b.labels;
}

export function readBottomBarPrefs(): BottomBarPrefs {
  const next = readStoredBottomBar() ?? DEFAULT_BOTTOM_BAR;
  if (!same(snapshot, next)) snapshot = next;
  return snapshot;
}

export function writeBottomBarPrefs(prefs: BottomBarPrefs): void {
  try {
    localStorage.setItem(BOTTOM_BAR_KEY, JSON.stringify(prefs));
  } catch {
    // Storage blocked: the choice lasts until the page closes.
  }
  if (!same(snapshot, prefs)) snapshot = { style: prefs.style, labels: prefs.labels };
  window.dispatchEvent(new Event(EVENT));
}

export function subscribeBottomBarPrefs(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Where the highlight sits: the index of the tab the route belongs to, or -1 when none does. */
export function activeTabIndex(routes: string[], activeRoute: string): number {
  return routes.findIndex((route) => activeRoute === route || activeRoute.startsWith(route + "/"));
}
