import type { NotificationPreferences } from "@/lib/types/type";

/** This device's IANA time zone ("Africa/Lagos"), or undefined when the browser won't say. */
export function deviceTimezone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Quiet hours that are on but never got a time zone run on UTC, so they start at the wrong time for
 * most people. Gives them this device's zone and returns the saved settings; null when there is
 * nothing to fix. A zone the person picked, UTC included, is never touched.
 */
export async function settleQuietHoursZone(loaded: {
  preferences?: Partial<NotificationPreferences>;
  timezoneChosen?: boolean;
}): Promise<NotificationPreferences | null> {
  const timezone = deviceTimezone();
  if (loaded.timezoneChosen !== false || !loaded.preferences?.dnd?.enabled || !timezone) return null;
  const res = await fetch("/api/push/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dnd: { timezone } }),
  });
  if (!res.ok) return null;
  return ((await res.json()) as { preferences?: NotificationPreferences }).preferences ?? null;
}
