import { settleQuietHoursZone } from "@/lib/quietHoursZone";
import type { NotificationPreferences } from "@/lib/types/type";

/**
 * Whether calls may make a sound here: the "Calls" switch in notification settings, which the socket
 * server applies to pushes. Kept in memory: read when the live connection opens, and set by the
 * settings page. On until known, so a call is never missed because a request was slow.
 */
let on = true;

export const callAlertsOn = () => on;

export function setCallAlerts(value: boolean) {
  on = value;
}

export async function loadCallAlerts(): Promise<void> {
  try {
    const res = await fetch("/api/push/settings");
    if (!res.ok) return;
    const loaded = (await res.json()) as { preferences?: Partial<NotificationPreferences>; timezoneChosen?: boolean };
    if (typeof loaded.preferences?.calls === "boolean") on = loaded.preferences.calls;
    await settleQuietHoursZone(loaded);
  } catch {
    // Offline: keep what we know.
  }
}
