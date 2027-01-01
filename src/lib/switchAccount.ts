import { stopAudio } from "@/lib/globalAudio";
import { clearFeedCache } from "@/lib/feedCache";
import { clearOfflineShell } from "@/lib/serviceWorker";
import { clearScreenMemory } from "@/lib/screenMemory";
import { resetForSignIn } from "@/lib/signInReset";

/** Changes whenever the account in use changes, so this browser's other tabs notice. */
const MARKER = "velo:account-switch";

const readMarker = (): string => {
  try {
    return localStorage.getItem(MARKER) ?? "";
  } catch {
    return "";
  }
};

/**
 * Starts using an organization's account (`orgId`), or goes back to one's own (null), and opens `next`. The page is loaded
 * again afterwards: nothing of one account may still be in memory when the other one is used.
 * Throws with a message to show when it could not be done.
 */
export async function switchAccount(orgId: string | null, next = "/home"): Promise<void> {
  const res = await fetch("/api/team/switch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ orgId }),
  }).catch(() => null);
  if (!res?.ok && res?.status !== 401) {
    const body = await res?.json().catch(() => null);
    throw new Error(body?.message || "Could not switch account. Check your connection and try again.");
  }
  stopAudio();
  void clearOfflineShell();
  void clearFeedCache();
  clearScreenMemory();
  await resetForSignIn();
  try {
    localStorage.setItem(MARKER, String(Date.now()));
  } catch {
    // Without storage other tabs find out on their next request.
  }
  window.location.replace(res.ok ? next : "/accounts/login");
}

/** Reloads this tab when another one switched: the sign-in is shared, but what is on screen here isn't. */
export function followAccountSwitches(reload: () => void = () => window.location.replace("/home")): () => void {
  const seen = readMarker();
  const check = () => {
    if (document.visibilityState !== "hidden" && readMarker() !== seen) reload();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === MARKER && event.newValue !== seen) reload();
  };
  window.addEventListener("storage", onStorage);
  // A tab that was asleep can miss the event above.
  document.addEventListener("visibilitychange", check);
  return () => {
    window.removeEventListener("storage", onStorage);
    document.removeEventListener("visibilitychange", check);
  };
}
