/** @jest-environment node */
import { ObjectId } from "mongodb";

import { requestInfo, sendSecurityNotice } from "@/lib/securityNotice";
import { securityNoticeText, type SecurityNoticeKind } from "@/lib/securityNoticeText";

const sendEmail = jest.fn();
const findOne = jest.fn();

jest.mock("@/lib/email", () => ({
  generateEmailHtml: (o: Record<string, string>) => JSON.stringify(o),
  sendEmail: (...a: unknown[]) => sendEmail(...a),
}));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => ({ findOne: (...a: unknown[]) => findOne(...a) }) };
    }
  },
}));

const id = new ObjectId().toHexString();
const at = new Date("2026-12-21T14:03:00Z");
const ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

beforeEach(() => {
  sendEmail.mockReset().mockResolvedValue({ id: "m" });
  findOne.mockReset().mockResolvedValue({ email: "ada@example.com", firstname: "Ada", lastname: "L" });
});

describe("securityNoticeText", () => {
  const kinds: SecurityNoticeKind[] = [
    "password_changed", "two_factor_enabled", "two_factor_disabled",
    "recovery_codes_regenerated", "passkey_added", "passkey_removed", "sessions_ended",
  ];
  it.each(kinds)("says what happened, when, and what to do for %s", (kind) => {
    const t = securityNoticeText(kind, { at, device: "Chrome on macOS", origin: { ip: "102.89.1.2", location: { city: "Lagos", country: "NG" } } });
    expect(t.subject).toMatch(/ - OyaGist$/);
    expect(t.message).toContain("21 Dec 2026, 14:03 UTC");
    expect(t.details).toContain("Device: Chrome on macOS");
    expect(t.details).toContain("Lagos, Nigeria · IP 102.89.1.2");
    expect(t.details).toContain("reset your password");
  });

  it("leaves out device and place when they are unknown", () => {
    const t = securityNoticeText("passkey_added", { at });
    expect(t.details).not.toMatch(/Device|Where/);
  });
});

describe("sendSecurityNotice", () => {
  it("emails the owner, with the device and a way to say it was not them", async () => {
    await sendSecurityNotice(id, "two_factor_disabled", { userAgent: ua, origin: { ip: "1.2.3.4" }, at });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const mail = sendEmail.mock.calls[0][0];
    expect(mail.to).toBe("ada@example.com");
    expect(mail.subject).toBe("Two-factor sign-in was turned off - OyaGist");
    const body = JSON.parse(mail.html);
    expect(body.message1).toContain("Chrome on macOS");
    expect(body.message1).toContain("IP 1.2.3.4");
    expect(body.link).toMatch(/\/accounts\/forgot-password$/);
  });

  it("is not tied to the login-alerts switch", async () => {
    await sendSecurityNotice(id, "password_changed");
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("sends nothing for an unknown account or a bad id", async () => {
    findOne.mockResolvedValue(null);
    await sendSecurityNotice(id, "password_changed");
    await sendSecurityNotice("not-an-id", "password_changed");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("never throws when the mail fails", async () => {
    sendEmail.mockRejectedValue(new Error("down"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    await expect(sendSecurityNotice(id, "password_changed")).resolves.toBeUndefined();
    log.mockRestore();
  });
});

describe("requestInfo", () => {
  it("reads the device from the headers", () => {
    expect(requestInfo(new Headers({ "user-agent": ua })).userAgent).toBe(ua);
  });
});
