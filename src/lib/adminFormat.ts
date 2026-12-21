// Pure helpers for the admin overview (no database), so they can be unit-tested.

/** An announcement is live when it is switched on and has not expired yet. */
export function isAnnouncementLive(
  a: { active?: boolean; expiresAt?: string | null },
  now: number = Date.now()
): boolean {
  if (!a.active) return false;
  if (!a.expiresAt) return true;
  const end = Date.parse(a.expiresAt);
  return Number.isNaN(end) || end > now;
}

/** "report_resolved" -> "Report resolved". */
export function describeAction(action: string): string {
  const words = action.replace(/[_-]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Action";
}

/** "5 min ago", "3 h ago", "2 d ago"; a date for anything older than a month. */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 30 * 86_400) return `${Math.floor(s / 86_400)} d ago`;
  return new Date(t).toISOString().slice(0, 10);
}
