/**
 * The chosen theme (`light | dark | system`) on this device, kept in localStorage under `theme`
 * so the inline script in `app/layout.tsx` can read it before the first paint. It is an external
 * store: React reads it with `useSyncExternalStore`, and other tabs stay in step via `storage`.
 * The account's copy lives in `Users.theme`; `ThemeProvider` keeps the two in step.
 */

export type Theme = "light" | "dark" | "system";

const KEY = "theme";
const EVENT = "velo:theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

export function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark" || value === "system";
}

/** The saved choice, or null when this device never chose one. */
export function readStoredTheme(): Theme | null {
  try {
    const raw = localStorage.getItem(KEY);
    return isTheme(raw) ? raw : null;
  } catch {
    return null;
  }
}

/** No saved choice means "follow the system", same as the inline script in the layout. */
export function readTheme(): Theme {
  return readStoredTheme() ?? "system";
}

export function writeTheme(theme: Theme): void {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Storage blocked: the choice lasts until the page closes.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function subscribeTheme(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia(DARK_QUERY).matches;
}

export function subscribeSystemTheme(onChange: () => void): () => void {
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** What is actually shown: "system" resolves to whatever the device prefers. */
export function resolveTheme(theme: Theme, systemDark: boolean): "light" | "dark" {
  if (theme === "system") return systemDark ? "dark" : "light";
  return theme;
}

export function applyTheme(resolved: "light" | "dark"): void {
  const root = document.documentElement;
  root.classList.toggle("dark", resolved === "dark");
  root.style.colorScheme = resolved;
}
