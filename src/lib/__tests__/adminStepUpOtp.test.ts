/** @jest-environment node */
import { NextRequest } from "next/server";

import { POST } from "@/app/api/admin/stepup/otp/route";

import { createThrottleDb } from "./helpers/throttleDb";

const getAdminUser = jest.fn();
const logAdminAction = jest.fn();
const setAdminStepUpCookie = jest.fn();
const getTwoFactorStatus = jest.fn();
const verifySecondFactor = jest.fn();
let throttleDb = createThrottleDb();

jest.mock("@/lib/admin", () => ({
  getAdminUser: (...a: unknown[]) => getAdminUser(...a),
  logAdminAction: (...a: unknown[]) => logAdminAction(...a),
  setAdminStepUpCookie: (...a: unknown[]) => setAdminStepUpCookie(...a),
}));
jest.mock("@/lib/twoFactor", () => ({
  getTwoFactorStatus: (...a: unknown[]) => getTwoFactorStatus(...a),
  verifySecondFactor: (...a: unknown[]) => verifySecondFactor(...a),
}));
jest.mock("@/lib/auth", () => ({ getSessionUserId: async () => "admin1" }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { getDb: async () => throttleDb.db };
    }
  },
}));

const post = (body: unknown) =>
  new NextRequest("http://localhost/api/admin/stepup/otp", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "5.5.5.5" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  process.env.VERCEL = "1";
  throttleDb = createThrottleDb();
  [getAdminUser, logAdminAction, setAdminStepUpCookie, getTwoFactorStatus, verifySecondFactor].forEach((m) => m.mockReset());
  getAdminUser.mockResolvedValue({ _id: "admin1", username: "root" });
  getTwoFactorStatus.mockResolvedValue({ enabled: true, recoveryLeft: 10 });
});

it("is closed to anyone who is not an admin, without looking at the code", async () => {
  getAdminUser.mockResolvedValue(null);
  expect((await POST(post({ code: "123456" }))).status).toBe(403);
  expect(verifySecondFactor).not.toHaveBeenCalled();
  expect(setAdminStepUpCookie).not.toHaveBeenCalled();
});

it("says what to do when the admin has not turned on two-factor, and starts nothing", async () => {
  getTwoFactorStatus.mockResolvedValue({ enabled: false, recoveryLeft: 0 });
  const res = await POST(post({ code: "123456" }));
  expect(res.status).toBe(409);
  expect((await res.json()).message).toContain("Turn on two-factor");
  expect(setAdminStepUpCookie).not.toHaveBeenCalled();
});

it("refuses a wrong code and gives no access", async () => {
  verifySecondFactor.mockResolvedValue({ ok: false });
  expect((await POST(post({ code: "000000" }))).status).toBe(400);
  expect(setAdminStepUpCookie).not.toHaveBeenCalled();
  expect(logAdminAction).not.toHaveBeenCalled();
});

it("gives the admin access, and logs how, on the right code", async () => {
  verifySecondFactor.mockResolvedValue({ ok: true, method: "totp", recoveryLeft: 10 });
  const res = await POST(post({ code: "123456" }));
  expect(res.status).toBe(200);
  expect(verifySecondFactor).toHaveBeenCalledWith("admin1", "123456");
  expect(setAdminStepUpCookie).toHaveBeenCalledWith(expect.anything(), "admin1");
  expect(logAdminAction).toHaveBeenCalledWith(
    expect.objectContaining({ adminId: "admin1", action: "admin_stepup", details: { method: "otp" } })
  );
});

it("logs a recovery code as such", async () => {
  verifySecondFactor.mockResolvedValue({ ok: true, method: "recovery", recoveryLeft: 9 });
  await POST(post({ code: "abcde-fghjk" }));
  expect(logAdminAction.mock.calls[0][0].details).toEqual({ method: "recovery_code" });
});

it("stops guessing: after ten wrong codes it is throttled before the check", async () => {
  verifySecondFactor.mockResolvedValue({ ok: false });
  for (let i = 0; i < 10; i++) expect((await POST(post({ code: "000000" }))).status).toBe(400);
  verifySecondFactor.mockClear();
  const res = await POST(post({ code: "123456" }));
  expect(res.status).toBe(429);
  expect(verifySecondFactor).not.toHaveBeenCalled();
});
