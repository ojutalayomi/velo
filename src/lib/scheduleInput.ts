/** Helpers between the browser's `datetime-local` input (local time, no zone) and ISO strings. */

const pad = (n: number) => String(n).padStart(2, "0");

/** `2026-11-28T09:30`, the value a datetime-local input understands, in the viewer's own time zone. */
export function toLocalInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** ISO string for what the person typed, or null when it is empty or not a date. */
export function fromLocalInputValue(value: string): string | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** Quick picks shown beside the input. */
export function schedulePresets(now = new Date()): { label: string; iso: string }[] {
  const inOneHour = new Date(now.getTime() + 60 * 60 * 1000);
  inOneHour.setSeconds(0, 0);
  const tomorrowMorning = new Date(now);
  tomorrowMorning.setDate(tomorrowMorning.getDate() + 1);
  tomorrowMorning.setHours(9, 0, 0, 0);
  const tonight = new Date(now);
  tonight.setHours(20, 0, 0, 0);
  const presets = [{ label: "In 1 hour", iso: inOneHour.toISOString() }];
  if (tonight.getTime() - now.getTime() > 60 * 60 * 1000) presets.push({ label: "Tonight, 8 PM", iso: tonight.toISOString() });
  presets.push({ label: "Tomorrow, 9 AM", iso: tomorrowMorning.toISOString() });
  return presets;
}

/** "Sat, Nov 28, 9:30 AM" */
export function formatScheduled(iso: string): string {
  return new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
