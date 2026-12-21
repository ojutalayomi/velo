/** @jest-environment node */
import {
  activityLabel,
  deviceSubtitle,
  deviceTitle,
  expiryLabel,
  methodLabel,
  sessionDetails,
  sortSessions,
  type DeviceSession,
} from "@/lib/sessionDisplay";
import { locationLabel } from "@/lib/sessionMeta";
import { originFromHeaders } from "@/lib/sessionOrigin";
import { alertTime, signInAlertText } from "@/lib/signInAlertText";

const now = Date.parse("2026-12-21T12:00:00Z");
const min = (m: number) => new Date(now - m * 60_000).toISOString();

const desktop: DeviceSession = {
  id: "1",
  userId: "u",
  deviceInfo: { browser: { name: "Chrome" }, os: { name: "macOS", version: "14" }, device: {} },
  createdAt: "2026-12-03T10:00:00Z",
  expiresAt: new Date(now + 12 * 86_400_000).toISOString(),
  isCurrent: false,
};

describe("device names", () => {
  it("names a computer by browser and system", () => {
    expect(deviceTitle(desktop.deviceInfo)).toBe("Chrome on macOS 14");
    expect(deviceSubtitle(desktop.deviceInfo)).toBe("");
  });
  it("names a phone by its model, with the browser underneath", () => {
    const phone = { browser: { name: "Chrome" }, os: { name: "Android", version: "14" }, device: { type: "mobile", vendor: "Samsung", model: "Galaxy S23" } };
    expect(deviceTitle(phone)).toBe("Samsung Galaxy S23");
    expect(deviceSubtitle(phone)).toBe("Chrome · Android 14");
  });
  it("falls back gracefully", () => {
    expect(deviceTitle({})).toBe("Unknown device");
    expect(deviceTitle({ browser: { name: "Firefox" } })).toBe("Firefox");
  });
});

describe("activity", () => {
  it("says this device is active now", () => {
    expect(activityLabel({ ...desktop, isCurrent: true }, now)).toBe("Active now");
  });
  it("uses last activity when known, the sign-in time when not", () => {
    expect(activityLabel({ ...desktop, lastActiveAt: min(2) }, now)).toBe("Active now");
    expect(activityLabel({ ...desktop, lastActiveAt: min(90) }, now)).toBe("Last active 1 hour ago");
    expect(activityLabel({ ...desktop, createdAt: min(3 * 24 * 60) }, now)).toBe("");
  });
});

describe("expiry and method", () => {
  it("counts days left", () => {
    expect(expiryLabel(new Date(now + 12 * 86_400_000).toISOString(), now)).toBe("Expires in 12 days");
    expect(expiryLabel(new Date(now + 3_600_000).toISOString(), now)).toBe("Expires today");
    expect(expiryLabel(new Date(now - 1000).toISOString(), now)).toBe("Expired");
  });
  it("names the sign-in method and ignores unknown ones", () => {
    expect(methodLabel("passkey")).toBe("Passkey");
    expect(methodLabel("password_2fa")).toBe("Password and two-factor code");
    expect(methodLabel("telepathy")).toBeNull();
    expect(methodLabel(undefined)).toBeNull();
  });
});

describe("sorting and details", () => {
  it("puts this device first, then the most recently used", () => {
    const a = { ...desktop, id: "a", lastActiveAt: min(60) };
    const b = { ...desktop, id: "b", lastActiveAt: min(5) };
    const c = { ...desktop, id: "c", isCurrent: true, lastActiveAt: min(500) };
    expect(sortSessions([a, b, c]).map((s) => s.id)).toEqual(["c", "b", "a"]);
  });
  it("shows the IP address on its own line, or says none was recorded", () => {
    expect(sessionDetails(desktop, now)).toEqual(["IP address not recorded", "started 3 Dec 2026", "Expires in 12 days"]);
    const rich = { ...desktop, ip: "102.89.1.2", location: { city: "Lagos", country: "NG" }, method: "passkey" as const };
    expect(sessionDetails(rich, now)).toEqual([
      "Lagos, Nigeria",
      "IP address 102.89.1.2",
      "Passkey · started 3 Dec 2026",
      "Expires in 12 days",
    ]);
  });
});

describe("origin from headers", () => {
  const headers = (h: Record<string, string>) => (name: string) => h[name];
  it("reads address and geo only when the host is trusted", () => {
    const h = headers({ "x-forwarded-for": "102.89.1.2, 10.0.0.1", "x-vercel-ip-city": "Ibadan%20North", "x-vercel-ip-country": "ng" });
    expect(originFromHeaders(h, "127.0.0.1", true)).toEqual({ ip: "102.89.1.2", location: { city: "Ibadan North", country: "NG" } });
    expect(originFromHeaders(h, "127.0.0.1", false)).toEqual({ ip: "127.0.0.1" });
  });
  it("has nothing to say when nothing is known", () => {
    expect(originFromHeaders(headers({}), undefined, true)).toEqual({});
  });
  it("ignores a country that is not a two-letter code and bounds long cities", () => {
    const out = originFromHeaders(headers({ "x-vercel-ip-country": "Nigeria", "x-vercel-ip-city": "x".repeat(500) }), undefined, true);
    expect(out.location?.country).toBeUndefined();
    expect(out.location?.city).toHaveLength(80);
  });
  it("labels places", () => {
    expect(locationLabel({ city: "Lagos", country: "NG" })).toBe("Lagos, Nigeria");
    expect(locationLabel({ country: "NG" })).toBe("Nigeria");
    expect(locationLabel(undefined)).toBeNull();
  });
});

describe("sign-in alert text", () => {
  it("names the time in UTC", () => {
    expect(alertTime(new Date("2026-12-21T14:03:00Z"))).toBe("21 Dec 2026, 14:03 UTC");
  });
  it("says what, where from, and what to do", () => {
    const { message, details } = signInAlertText({
      at: new Date("2026-12-21T14:03:00Z"),
      device: "Chrome on macOS 14",
      origin: { ip: "102.89.1.2", location: { city: "Lagos", country: "NG" } },
    });
    expect(message).toContain("21 Dec 2026, 14:03 UTC");
    expect(details).toContain("Device: Chrome on macOS 14");
    expect(details).toContain("Where: Lagos, Nigeria · IP 102.89.1.2");
    expect(details).toContain("change your password");
  });
  it("leaves out where when it is not known", () => {
    expect(signInAlertText({ at: new Date(0), device: "Firefox" }).details).not.toContain("Where");
  });
});
