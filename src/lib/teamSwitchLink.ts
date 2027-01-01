/**
 * The address a team notification opens: it changes to the organization's account, then shows `next`.
 * Only a tapped notification changes the account by itself (the service worker leaves a note, see `tappedNote`);
 * the same link anywhere else, such as in a message, asks first. Client-safe.
 */
export const switchLink = (orgId: string, next: string) => `/accounts/switch?to=${orgId}&next=${encodeURIComponent(next)}`;

/** Same names as in `serviceworker/index.js`. */
const NOTES_CACHE = "velo-switch-notes";
const NOTE_LIFE_MS = 60_000;

/** A page of this app to go to, or Home. */
export function safeNext(value: string | null): string {
  if (!value?.startsWith("/") || /^\/[/\\]/.test(value) || /[\\\p{Cc}]/u.test(value)) return "/home";
  return value;
}

/** Whether this address was opened by tapping a notification just now. The note works once. */
export async function tappedNote(href: string): Promise<boolean> {
  try {
    const cache = await caches.open(NOTES_CACHE);
    const note = await cache.match(href);
    await cache.delete(href);
    return !!note && Date.now() - Number(await note.text()) < NOTE_LIFE_MS;
  } catch {
    return false;
  }
}
