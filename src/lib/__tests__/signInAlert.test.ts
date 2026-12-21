/** @jest-environment node */
import { sendSignInAlert } from "@/lib/signInAlert";

const sendEmail = jest.fn();
const getPrivacySettings = jest.fn();

jest.mock("@/lib/email", () => ({
  generateEmailHtml: (o: Record<string, string>) => JSON.stringify(o),
  sendEmail: (...a: unknown[]) => sendEmail(...a),
}));
jest.mock("@/lib/userPrivacy", () => ({ getPrivacySettings: (...a: unknown[]) => getPrivacySettings(...a) }));

const user = { _id: "u1", email: "ada@example.com", firstname: "Ada", lastname: "L" };
const info = {
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  origin: { ip: "102.89.1.2", location: { city: "Lagos", country: "NG" } },
  at: new Date("2026-12-21T14:03:00Z"),
};

beforeEach(() => {
  [sendEmail, getPrivacySettings].forEach((m) => m.mockReset());
  sendEmail.mockResolvedValue({ id: "m" });
  getPrivacySettings.mockResolvedValue({ loginAlerts: true });
});

it("emails the owner the device, place and time", async () => {
  await sendSignInAlert(user, info);
  expect(sendEmail).toHaveBeenCalledTimes(1);
  const mail = sendEmail.mock.calls[0][0];
  expect(mail.to).toBe("ada@example.com");
  expect(mail.subject).toBe("New sign-in to your OyaGist account");
  const body = JSON.parse(mail.html);
  expect(body.message).toContain("21 Dec 2026, 14:03 UTC");
  expect(body.message1).toContain("Chrome on macOS");
  expect(body.message1).toContain("Lagos, Nigeria · IP 102.89.1.2");
  expect(body.link).toMatch(/\/accounts\/forgot-password$/);
});

it("sends nothing when the person switched login alerts off", async () => {
  getPrivacySettings.mockResolvedValue({ loginAlerts: false });
  await sendSignInAlert(user, info);
  expect(sendEmail).not.toHaveBeenCalled();
});

it("does not turn a mail failure into a failed sign-in", async () => {
  sendEmail.mockRejectedValue(new Error("mail down"));
  jest.spyOn(console, "error").mockImplementation(() => {});
  await expect(sendSignInAlert(user, info)).resolves.toBeUndefined();
});

it("does not turn an unreadable setting into a failed sign-in either", async () => {
  getPrivacySettings.mockRejectedValue(new Error("db down"));
  jest.spyOn(console, "error").mockImplementation(() => {});
  await expect(sendSignInAlert(user, info)).resolves.toBeUndefined();
});
