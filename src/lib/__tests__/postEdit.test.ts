import { canHaveEmptyCaption, editBlocker, POST_EDIT_WINDOW_MS } from "@/lib/postEdit";
import { captionLimitFor, DEFAULT_POST_LIMITS, readPostLimits } from "@/lib/postLimits";

const now = Date.parse("2026-12-30T12:00:00.000Z");
const at = (age: number) => ({ UserId: "u1", Type: "post", TimeOfPost: new Date(now - age).toISOString() });
const me = { id: "u1", verified: true };

it("lets a verified author edit for 24 hours", () => {
  expect(editBlocker(at(POST_EDIT_WINDOW_MS - 60_000), me, now)).toBeNull();
  expect(editBlocker(at(POST_EDIT_WINDOW_MS), me, now)).toMatch(/24 hours/);
});

it("refuses everyone and everything else", () => {
  expect(editBlocker(at(0), { id: "u2", verified: true }, now)).not.toBeNull();
  expect(editBlocker(at(0), { id: "u1", verified: undefined }, now)).not.toBeNull();
  for (const change of [{ Type: "comment" }, { Type: "repost" }, { scheduledFor: "x" }, { hidden: true }]) {
    expect(editBlocker({ ...at(0), ...change }, me, now)).not.toBeNull();
  }
});

it("allows no words only beside something else", () => {
  expect(canHaveEmptyCaption({ Type: "post", Image: [] })).toBe(false);
  expect(canHaveEmptyCaption({ Type: "post", Image: ["a"] })).toBe(true);
});

it("falls back to the default limits", () => {
  expect(readPostLimits({ standard: 5, verified: 9 })).toEqual(DEFAULT_POST_LIMITS);
  expect(captionLimitFor(true, DEFAULT_POST_LIMITS)).toBe(10_000);
  expect(captionLimitFor(undefined, DEFAULT_POST_LIMITS)).toBe(1000);
});
