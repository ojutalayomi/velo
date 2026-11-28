/** @jest-environment node */
import { MAX_REPORT_DETAILS, reportThrottleRules, validateReportBody } from "@/lib/reportRules";

const ME = "64b7f0c2a1b2c3d4e5f60718";
const OTHER = "64b7f0c2a1b2c3d4e5f60999";
const base = { type: "post", targetId: "post-1", reason: "spam" };

describe("validateReportBody", () => {
  it("accepts a valid report and trims the details", () => {
    expect(validateReportBody({ ...base, details: "  rude  " }, ME)).toEqual({ ok: true, type: "post", targetId: "post-1", reason: "spam", details: "rude" });
    expect(validateReportBody({ type: "user", targetId: OTHER, reason: "harassment" }, ME)).toMatchObject({ ok: true, details: undefined });
  });

  it("ignores a targetUserId the client sends", () => {
    const out = validateReportBody({ ...base, targetUserId: OTHER }, ME);
    expect(out).toMatchObject({ ok: true });
    expect(out).not.toHaveProperty("targetUserId");
  });

  it("refuses unknown types, reasons and malformed targets", () => {
    expect(validateReportBody({ ...base, type: "comment" }, ME)).toMatchObject({ ok: false });
    expect(validateReportBody({ ...base, reason: "because" }, ME)).toMatchObject({ ok: false });
    expect(validateReportBody({ ...base, reason: { $ne: "" } }, ME)).toMatchObject({ ok: false });
    for (const targetId of ["", "x".repeat(101), 5, null, { $ne: 1 }, ["a"], undefined]) {
      expect(validateReportBody({ ...base, targetId }, ME)).toMatchObject({ ok: false });
    }
  });

  it("needs real database ids for users and groups", () => {
    for (const type of ["user", "group"]) {
      expect(validateReportBody({ type, targetId: "not-an-id", reason: "spam" }, ME)).toMatchObject({ ok: false });
      expect(validateReportBody({ type, targetId: OTHER, reason: "spam" }, ME)).toMatchObject({ ok: true });
    }
  });

  it("limits details and refuses reporting yourself", () => {
    expect(validateReportBody({ ...base, details: "a".repeat(MAX_REPORT_DETAILS + 1) }, ME)).toMatchObject({ ok: false });
    expect(validateReportBody({ ...base, details: 5 }, ME)).toMatchObject({ ok: false });
    expect(validateReportBody({ type: "user", targetId: ME, reason: "spam" }, ME)).toMatchObject({ ok: false });
  });

  it("refuses bodies that are not objects", () => {
    for (const body of [null, undefined, "x", 3, []]) expect(validateReportBody(body, ME)).toMatchObject({ ok: false });
  });
});

it("throttles per reporter, hourly and daily", () => {
  const rules = reportThrottleRules(ME);
  expect(rules.map((r) => r.name)).toEqual(["report-hour", "report-day"]);
  expect(rules.every((r) => r.subject === ME)).toBe(true);
  expect(rules[0].limit).toBeLessThan(rules[1].limit);
});
