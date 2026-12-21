/** @jest-environment node */
import { NextRequest } from "next/server";

import { POST as disable } from "@/app/api/2fa/disable/route";
import { POST as enable } from "@/app/api/2fa/enable/route";
import { POST as verifyLogin } from "@/app/api/2fa/verify-login/route";
import { signLoginChallenge } from "@/lib/twoFactorChallenge";

import { createThrottleDb } from "./helpers/throttleDb";

const setSession = jest.fn();
const sendAlert = jest.fn();
const sendNotice = jest.fn();
const verifySecondFactor = jest.fn();
const confirmSetup = jest.fn();
const disableTwoFactor = jest.fn();
const updateOne = jest.fn();
let sessionUser: string | null;
let userDoc: Record<string, unknown> | null;
let throttleDb = createThrottleDb();

const U = "64b7f0c2a1b2c3d4e5f60718";

jest.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "jest-agent", "x-forwarded-for": "5.5.5.5" }),
}));
jest.mock("@/lib/auth", () => ({ setCookie: jest.fn(), getSessionUserId: async () => sessionUser }));
jest.mock("@/lib/securityNotice", () => ({
  sendSecurityNotice: (...a: unknown[]) => sendNotice(...a),
  requestInfo: () => ({ userAgent: "jest", origin: {} }),
}));
jest.mock("@/lib/signInAlert", () => ({ sendSignInAlert: (...a: unknown[]) => sendAlert(...a) }));
jest.mock("@/lib/twoFactor", () => ({
  verifySecondFactor: (...a: unknown[]) => verifySecondFactor(...a),
  confirmSetup: (...a: unknown[]) => confirmSetup(...a),
  disableTwoFactor: (...a: unknown[]) => disableTwoFactor(...a),
}));
jest.mock("@/lib/suspension", () => ({
  SUSPENDED_MESSAGE: "Account suspended",
  AccountSuspendedError: class AccountSuspendedError extends Error {},
}));
jest.mock("@/lib/class/User", () => ({
  SocialMediaUser: class {
    constructor(public data: Record<string, unknown>) {}
    async setSession(...a: unknown[]) {
      return setSession(...a);
    }
    getClientSafeData() {
      return { username: this.data.username };
    }
  },
}));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return {
        users: () => ({ findOne: async () => userDoc, updateOne }),
        getDb: async () => throttleDb.db,
      };
    }
  },
}));

const post = (url: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "5.5.5.5" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  process.env.VERCEL = "1";
  throttleDb = createThrottleDb();
  [setSession, sendAlert, sendNotice, verifySecondFactor, confirmSetup, disableTwoFactor, updateOne].forEach((m) => m.mockReset());
  sessionUser = U;
  userDoc = { _id: U, username: "ada", email: "ada@example.com" };
});

describe("POST /api/2fa/verify-login", () => {
  it("refuses a missing, forged or expired challenge without looking at the code", async () => {
    for (const challenge of [undefined, "nope", 5]) {
      const res = await verifyLogin(post("/api/2fa/verify-login", { challenge, code: "123456" }));
      expect(res.status).toBe(401);
      expect((await res.json()).code).toBe("challenge_expired");
    }
    expect(verifySecondFactor).not.toHaveBeenCalled();
    expect(setSession).not.toHaveBeenCalled();
  });

  it("does not start a session on a wrong code", async () => {
    verifySecondFactor.mockResolvedValue({ ok: false });
    const res = await verifyLogin(post("/api/2fa/verify-login", { challenge: await signLoginChallenge(U), code: "000000" }));
    expect(res.status).toBe(401);
    expect(setSession).not.toHaveBeenCalled();
    expect(sendAlert).not.toHaveBeenCalled();
  });

  it("starts the session with where and how it began, and sends the alert, on the right code", async () => {
    verifySecondFactor.mockResolvedValue({ ok: true, method: "totp", recoveryLeft: 10 });
    const res = await verifyLogin(post("/api/2fa/verify-login", { challenge: await signLoginChallenge(U), code: "123456" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ username: "ada" });
    expect(verifySecondFactor).toHaveBeenCalledWith(U, "123456");
    expect(setSession.mock.calls[0][5]).toEqual({ ip: "5.5.5.5", method: "password_2fa" });
    expect(sendAlert).toHaveBeenCalledTimes(1);
  });

  it("stops guessing: ten wrong codes, then it is throttled even before checking", async () => {
    verifySecondFactor.mockResolvedValue({ ok: false });
    const challenge = await signLoginChallenge(U);
    for (let i = 0; i < 10; i++) {
      expect((await verifyLogin(post("/api/2fa/verify-login", { challenge, code: "000000" }))).status).toBe(401);
    }
    verifySecondFactor.mockClear();
    const res = await verifyLogin(post("/api/2fa/verify-login", { challenge, code: "123456" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
    expect(verifySecondFactor).not.toHaveBeenCalled();
  });

  it("refuses a suspended account", async () => {
    const { AccountSuspendedError } = jest.requireMock("@/lib/suspension");
    verifySecondFactor.mockResolvedValue({ ok: true, method: "totp", recoveryLeft: 1 });
    setSession.mockRejectedValue(new AccountSuspendedError());
    const res = await verifyLogin(post("/api/2fa/verify-login", { challenge: await signLoginChallenge(U), code: "123456" }));
    expect(res.status).toBe(403);
  });
});

describe("POST /api/2fa/disable", () => {
  it("needs a session", async () => {
    sessionUser = null;
    expect((await disable(post("/api/2fa/disable", { code: "123456" }))).status).toBe(401);
    expect(disableTwoFactor).not.toHaveBeenCalled();
  });

  it("keeps it on when the code is wrong, so a stolen session alone cannot turn it off", async () => {
    verifySecondFactor.mockResolvedValue({ ok: false });
    expect((await disable(post("/api/2fa/disable", { code: "000000" }))).status).toBe(400);
    expect(disableTwoFactor).not.toHaveBeenCalled();
    expect(sendNotice).not.toHaveBeenCalled();
  });

  it("turns it off on a right code", async () => {
    verifySecondFactor.mockResolvedValue({ ok: true, method: "totp", recoveryLeft: 3 });
    expect((await disable(post("/api/2fa/disable", { code: "123456" }))).status).toBe(200);
    expect(disableTwoFactor).toHaveBeenCalledWith(U);
    expect(sendNotice).toHaveBeenCalledWith(U, "two_factor_disabled", expect.anything());
  });
});

describe("POST /api/2fa/enable", () => {
  it("returns the recovery codes once, on the right first code", async () => {
    confirmSetup.mockResolvedValue({ recoveryCodes: ["aaaaa-bbbbb"] });
    const res = await enable(post("/api/2fa/enable", { code: "123456" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { recoveryCodes: ["aaaaa-bbbbb"] } });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(sendNotice).toHaveBeenCalledWith(U, "two_factor_enabled", expect.anything());
  });

  it("says so on a wrong code", async () => {
    confirmSetup.mockResolvedValue(null);
    expect((await enable(post("/api/2fa/enable", { code: "000000" }))).status).toBe(400);
    expect(sendNotice).not.toHaveBeenCalled();
  });
});
