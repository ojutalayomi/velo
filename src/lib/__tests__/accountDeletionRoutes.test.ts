/** @jest-environment node */
import bcrypt from "bcrypt";
import { ObjectId } from "mongodb";
import type { NextRequest } from "next/server";

import { DELETE, GET, POST } from "@/app/api/account/delete/route";
import { POST as cancelLink } from "@/app/api/account/delete/cancel/route";
import { POST as sendCode } from "@/app/api/account/delete/code/route";
import { GET as sweep } from "@/app/api/cron/verifications/route";
import { newSecret } from "@/lib/accountTokens";
import { isBlockedWhenReadOnly } from "@/lib/readOnly";

import { flushAfter } from "./helpers/after";
import { createFakeUsers } from "./helpers/fakeUsers";
import { createThrottleDb } from "./helpers/throttleDb";

const U = new ObjectId().toHexString();
const deleteAt = new Date("2027-01-14T10:00:00Z");
let mockSession: string | null;
let mockUsers: ReturnType<typeof createFakeUsers>;
let mockThrottle: ReturnType<typeof createThrottleDb>;
const mockM = {
  request: jest.fn(), pending: jest.fn(), keep: jest.fn(), byLink: jest.fn(), makeCode: jest.fn(), spend: jest.fn(), sweepDeletions: jest.fn(),
  sweepVerifications: jest.fn(), twoFactor: jest.fn(), second: jest.fn(), stopRenew: jest.fn(), codeMail: jest.fn(), scheduledMail: jest.fn(),
};

jest.mock("next/headers", () => ({ headers: async () => new Headers({ host: "evil.example" }) }));
jest.mock("@/lib/auth", () => ({ getSessionUserId: async () => mockSession }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => mockUsers.collection, getDb: async () => mockThrottle.db };
    }
  },
}));
jest.mock("@/lib/accountDeletion", () => ({
  requestDeletion: (...a: unknown[]) => mockM.request(...a),
  pendingDeletion: (...a: unknown[]) => mockM.pending(...a),
  keepAccount: (...a: unknown[]) => mockM.keep(...a),
  keepAccountByLink: (...a: unknown[]) => mockM.byLink(...a),
  createDeletionCode: (...a: unknown[]) => mockM.makeCode(...a),
  spendDeletionCode: (...a: unknown[]) => mockM.spend(...a),
  sweepAccountDeletions: () => mockM.sweepDeletions(),
}));
jest.mock("@/lib/accountDeletionMail", () => ({
  deletionCodeMail: async (...a: unknown[]) => mockM.codeMail(...a),
  deletionScheduledMail: async (...a: unknown[]) => mockM.scheduledMail(...a),
}));
jest.mock("@/lib/twoFactor", () => ({
  isTwoFactorEnabled: async () => mockM.twoFactor(),
  verifySecondFactor: async (...a: unknown[]) => mockM.second(...a),
}));
jest.mock("@/lib/verification", () => ({ stopAutoRenew: async (...a: unknown[]) => mockM.stopRenew(...a) }));
jest.mock("@/lib/verificationPayments", () => ({ sweepVerifications: () => mockM.sweepVerifications() }));

const req = (body: unknown = {}) =>
  new Request("http://velo.test/api/account/delete", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
const person = (over: Record<string, unknown> = {}) =>
  createFakeUsers([{ _id: new ObjectId(U), email: "ada@x.test", password: bcrypt.hashSync("right-pass", 4), providers: {}, ...over }] as never);

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  process.env.NEXT_PUBLIC_BASE_URL = "https://velo.test";
  Object.values(mockM).forEach((fn) => fn.mockReset());
  mockSession = U;
  mockUsers = person();
  mockThrottle = createThrottleDb();
  mockM.request.mockResolvedValue({ deleteAt, keepSecret: "s3cret" });
  mockM.pending.mockResolvedValue(null);
  mockM.twoFactor.mockReturnValue(false);
});

it("needs a session everywhere the owner acts", async () => {
  mockSession = null;
  for (const res of [await GET(), await POST(req()), await DELETE(), await sendCode(req())]) expect(res.status).toBe(401);
  expect(mockM.request).not.toHaveBeenCalled();
});

it("starts the hold on the right password, stops renewal and emails a way back", async () => {
  expect((await POST(req({ password: "wrong" }))).status).toBe(400);
  expect(mockM.request).not.toHaveBeenCalled();

  const res = await POST(req({ password: "right-pass" }));
  await flushAfter();
  expect(res.status).toBe(200);
  expect(mockM.request).toHaveBeenCalledWith(U);
  expect(mockM.stopRenew).toHaveBeenCalledWith(U);
  const [to, , at, link] = mockM.scheduledMail.mock.calls[0];
  expect([to, at]).toEqual(["ada@x.test", deleteAt]);
  expect(link).toContain("accounts/keep-account?token=s3cret");
  expect(link).not.toContain("evil.example");
});

it("also needs the authentication code when two-factor is on", async () => {
  mockM.twoFactor.mockReturnValue(true);
  mockM.second.mockResolvedValue({ ok: false });
  expect((await POST(req({ password: "right-pass", code: "000000" }))).status).toBe(400);
  expect(mockM.request).not.toHaveBeenCalled();
  mockM.second.mockResolvedValue({ ok: true });
  expect((await POST(req({ password: "right-pass", code: "123456" }))).status).toBe(200);
});

it("uses an emailed code for a Google account, whatever password is sent", async () => {
  mockUsers = person({ providers: { google: { id: "g" } } });
  mockM.makeCode.mockResolvedValue("123456");
  expect((await sendCode(req())).status).toBe(200);
  expect(mockM.codeMail).toHaveBeenCalledWith("ada@x.test", expect.anything(), "123456");

  mockM.spend.mockResolvedValue(false);
  expect((await POST(req({ password: "right-pass" }))).status).toBe(400);
  mockM.spend.mockResolvedValue(true);
  expect((await POST(req({ emailCode: "123456" }))).status).toBe(200);
});

it("sends no code to an account that has a password, and refuses admins", async () => {
  expect((await sendCode(req())).status).toBe(409);
  mockUsers = person({ role: "admin" });
  expect((await POST(req({ password: "right-pass" }))).status).toBe(409);
  expect(mockM.request).not.toHaveBeenCalled();
});

it("limits guesses", async () => {
  const statuses = [];
  for (let i = 0; i < 9; i++) statuses.push((await POST(req({ password: "wrong" }))).status);
  expect(statuses).toEqual([...Array(8).fill(400), 429]);
});

it("keeps the account from settings and from the link, but not once deletion has begun", async () => {
  mockM.keep.mockResolvedValue(true);
  expect((await DELETE()).status).toBe(200);
  mockM.keep.mockResolvedValue(false);
  mockM.pending.mockResolvedValue(deleteAt);
  expect((await DELETE()).status).toBe(409);

  mockSession = null;
  mockM.byLink.mockResolvedValue(true);
  expect((await cancelLink(req({ token: newSecret() }))).status).toBe(200);
  expect((await cancelLink(req({ token: "short" }))).status).toBe(400);
  mockM.byLink.mockResolvedValue(false);
  expect((await cancelLink(req({ token: newSecret() }))).status).toBe(400);
});

it("works while the site is read-only", () => {
  for (const path of ["", "/code", "/cancel"]) expect(isBlockedWhenReadOnly("POST", `/api/account/delete${path}`)).toBe(false);
  expect(isBlockedWhenReadOnly("DELETE", "/api/account/delete")).toBe(false);
});

it("is swept every hour, whatever happens to the verifications", async () => {
  process.env.PUSH_INTERNAL_SECRET = "shared";
  const call = (secret: string) => sweep(new Request("http://velo.test", { headers: { "x-push-secret": secret } }) as unknown as NextRequest);
  expect((await call("nope")).status).toBe(401);
  mockM.sweepVerifications.mockResolvedValue({ renewed: 0, ended: 1, reminded: 0 });
  mockM.sweepDeletions.mockResolvedValue({ deleted: 1, failed: 0 });
  expect((await (await call("shared")).json()).data).toEqual({ renewed: 0, ended: 1, reminded: 0, accountDeletions: { deleted: 1, failed: 0 } });

  const quiet = jest.spyOn(console, "error").mockImplementation(() => undefined);
  mockM.sweepVerifications.mockRejectedValue(new Error("x"));
  expect((await call("shared")).status).toBe(500);
  expect(mockM.sweepDeletions).toHaveBeenCalledTimes(2);
  quiet.mockRestore();
});
