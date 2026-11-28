import { formatScheduled, fromLocalInputValue, schedulePresets, toLocalInputValue } from "@/lib/scheduleInput";
import { CLAIM_TIMEOUT_MS, MAX_SCHEDULE_AHEAD_MS, MIN_SCHEDULE_AHEAD_MS, pollOutlivesSchedule, validateScheduledFor } from "@/lib/scheduling";

const now = new Date("2026-11-28T10:00:00.000Z");
const at = (ms: number) => new Date(now.getTime() + ms).toISOString();

describe("validateScheduledFor", () => {
  it("accepts a time between a minute and a year away", () => {
    expect(validateScheduledFor(at(MIN_SCHEDULE_AHEAD_MS), now)).toEqual({ ok: true, iso: at(MIN_SCHEDULE_AHEAD_MS) });
    expect(validateScheduledFor(at(MAX_SCHEDULE_AHEAD_MS), now).ok).toBe(true);
  });
  it("refuses the past, the too-soon, the too-far and junk", () => {
    for (const value of [at(-1000), at(MIN_SCHEDULE_AHEAD_MS - 1), at(MAX_SCHEDULE_AHEAD_MS + 1), "soon", "", undefined, 5]) {
      expect(validateScheduledFor(value, now).ok).toBe(false);
    }
  });
  it("gives a reason", () => {
    const check = validateScheduledFor(at(1000), now);
    expect(check.ok === false && check.error).toMatch(/minute/);
  });
});

describe("pollOutlivesSchedule", () => {
  it("needs the poll to still be open when the post goes live", () => {
    expect(pollOutlivesSchedule(undefined, at(120_000))).toBe(true);
    expect(pollOutlivesSchedule({ expiresAt: at(60_000) }, at(120_000))).toBe(false);
    expect(pollOutlivesSchedule({ expiresAt: at(600_000) }, at(120_000))).toBe(true);
  });
  it("keeps a stuck claim retryable", () => expect(CLAIM_TIMEOUT_MS).toBeGreaterThan(60_000));
});

describe("schedule input helpers", () => {
  it("round-trips local time", () => {
    const date = new Date(2026, 10, 28, 9, 5);
    expect(toLocalInputValue(date)).toBe("2026-11-28T09:05");
    expect(fromLocalInputValue("2026-11-28T09:05")).toBe(date.toISOString());
    expect(fromLocalInputValue("")).toBeNull();
    expect(fromLocalInputValue("nope")).toBeNull();
  });
  it("offers presets that are all in the future, and skips tonight once it's late", () => {
    const morning = new Date(2026, 10, 28, 8, 0);
    const labels = schedulePresets(morning).map((p) => p.label);
    expect(labels).toEqual(["In 1 hour", "Tonight, 8 PM", "Tomorrow, 9 AM"]);
    const late = new Date(2026, 10, 28, 19, 30);
    expect(schedulePresets(late).map((p) => p.label)).toEqual(["In 1 hour", "Tomorrow, 9 AM"]);
    for (const preset of schedulePresets(morning)) expect(new Date(preset.iso).getTime()).toBeGreaterThan(morning.getTime());
  });
  it("formats a time for display", () => expect(formatScheduled(at(0))).toMatch(/\d/));
});
