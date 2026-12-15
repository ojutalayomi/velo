/**
 * Whether post videos start by themselves (muted) when they scroll into view. A per-device choice,
 * kept in localStorage: mobile data on a phone and Wi-Fi on a laptop want different answers.
 */
export type VideoAutoplay = "always" | "wifi" | "never";

export const VIDEO_AUTOPLAY_KEY = "velo:video-autoplay";
export const DEFAULT_VIDEO_AUTOPLAY: VideoAutoplay = "wifi";
export const VIDEO_AUTOPLAY_OPTIONS: { value: VideoAutoplay; label: string }[] = [
  { value: "always", label: "Always" },
  { value: "wifi", label: "On Wi-Fi only" },
  { value: "never", label: "Never" },
];

export function parseVideoAutoplay(raw: string | null | undefined): VideoAutoplay {
  return raw === "always" || raw === "wifi" || raw === "never" ? raw : DEFAULT_VIDEO_AUTOPLAY;
}

/** What the Network Information API says, where the browser has it (not Safari or Firefox). */
export type ConnectionInfo = { type?: string; effectiveType?: string; saveData?: boolean } | undefined;

/**
 * Whether a video may start now. "wifi" trusts the connection type when the browser reports it, and
 * otherwise only refuses on data saver or a very slow link (Safari reports nothing, so it allows).
 */
export function autoplayAllowed(choice: VideoAutoplay, connection: ConnectionInfo): boolean {
  if (choice === "never") return false;
  if (choice === "always") return !connection?.saveData;
  if (!connection) return true;
  if (connection.saveData) return false;
  if (connection.type) return connection.type === "wifi" || connection.type === "ethernet";
  return connection.effectiveType !== "slow-2g" && connection.effectiveType !== "2g";
}

const listeners = new Set<() => void>();

export function getVideoAutoplay(): VideoAutoplay {
  if (typeof window === "undefined") return DEFAULT_VIDEO_AUTOPLAY;
  try {
    return parseVideoAutoplay(localStorage.getItem(VIDEO_AUTOPLAY_KEY));
  } catch {
    return DEFAULT_VIDEO_AUTOPLAY;
  }
}

export function setVideoAutoplay(choice: VideoAutoplay): void {
  try {
    localStorage.setItem(VIDEO_AUTOPLAY_KEY, choice);
  } catch {
    /* not remembered */
  }
  listeners.forEach((listener) => listener());
}

export function subscribeVideoAutoplay(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === VIDEO_AUTOPLAY_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Checked at the moment a video comes into view. */
export function canAutoplayVideo(): boolean {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { connection?: ConnectionInfo }).connection;
  return autoplayAllowed(getVideoAutoplay(), connection);
}
