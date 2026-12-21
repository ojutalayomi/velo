import { describeAction, isAnnouncementLive, timeAgo } from "@/lib/adminFormat";

describe("adminStats helpers", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");

  it("treats an announcement as live only when on and not expired", () => {
    expect(isAnnouncementLive({ active: false }, now)).toBe(false);
    expect(isAnnouncementLive({ active: true }, now)).toBe(true);
    expect(isAnnouncementLive({ active: true, expiresAt: null }, now)).toBe(true);
    expect(isAnnouncementLive({ active: true, expiresAt: "2026-12-21T11:00:00Z" }, now)).toBe(false);
    expect(isAnnouncementLive({ active: true, expiresAt: "2026-12-22T00:00:00Z" }, now)).toBe(true);
  });

  it("makes audit actions readable", () => {
    expect(describeAction("report_resolved")).toBe("Report resolved");
    expect(describeAction("")).toBe("Action");
  });

  it("formats relative time", () => {
    expect(timeAgo("2026-12-21T11:59:30Z", now)).toBe("just now");
    expect(timeAgo("2026-12-21T11:30:00Z", now)).toBe("30 min ago");
    expect(timeAgo("2026-12-21T09:00:00Z", now)).toBe("3 h ago");
    expect(timeAgo("2026-12-19T12:00:00Z", now)).toBe("2 d ago");
    expect(timeAgo("2026-01-05T12:00:00Z", now)).toBe("2026-01-05");
    expect(timeAgo("nope", now)).toBe("");
  });
});
