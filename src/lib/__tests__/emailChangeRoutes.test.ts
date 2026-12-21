/** @jest-environment node */
import bcrypt from "bcrypt";
import { ObjectId } from "mongodb";
import type { NextRequest } from "next/server";

import { DELETE, GET, POST } from "@/app/api/account/email/route";
import { POST as cancelLink } from "@/app/api/account/email/cancel/route";
import { POST as confirmLink } from "@/app/api/account/email/confirm/route";
import { newSecret } from "@/lib/accountTokens";

import { flushAfter } from "./helpers/after";
import { createFakeUsers } from "./helpers/fakeUsers";
import { createThrottleDb } from "./helpers/throttleDb";

const U = new ObjectId().toHexString();
let sessionUser: string | null;
let users: ReturnType<typeof createFakeUsers>;
let throttleDb: ReturnType<typeof createThrottleDb>;
const m = {
  allowed: jest.fn(), inUse: jest.fn(), start: jest.fn(), pending: jest.fn(), drop: jest.fn(),
  applyDue: jest.fn(),
  confirm: jest.fn(), cancel: jest.fn(), twoFactor: jest.fn(), second: jest.fn(),
  confirmMail: jest.fn(), requestedMail: jest.fn(), heldMail: jest.fn(), existsMail: jest.fn(),
};

jest.mock("next/headers", () => ({ headers: async () => new Headers({ host: "evil.example" }) }));
jest.mock("@/lib/auth", () => ({ getSessionUserId: async () => sessionUser }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => users.collection, getDb: async () => throttleDb.db };
    }
  },
}));
jest.mock("@/lib/emailChange", () => ({
  isEmailChangeAllowed: (...a: unknown[]) => m.allowed(...a),
  emailInUse: (...a: unknown[]) => m.inUse(...a),
  startEmailChange: (...a: unknown[]) => m.start(...a),
  pendingEmailChange: (...a: unknown[]) => m.pending(...a),
  dropPendingEmailChange: (...a: unknown[]) => m.drop(...a),
  applyDueEmailChanges: (...a: unknown[]) => m.applyDue(...a),
  confirmEmailChange: (...a: unknown[]) => m.confirm(...a),
  cancelEmailChange: (...a: unknown[]) => m.cancel(...a),
}));
jest.mock("@/lib/emailChangeMail", () => ({
  emailChangeConfirmMail: (...a: unknown[]) => m.confirmMail(...a),
  emailChangeRequestedMail: (...a: unknown[]) => m.requestedMail(...a),
  emailChangeHeldMail: (...a: unknown[]) => m.heldMail(...a),
}));
jest.mock("@/lib/email", () => ({ accountExistsEmail: (...a: unknown[]) => m.existsMail(...a) }));
jest.mock("@/lib/twoFactor", () => ({
  isTwoFactorEnabled: (...a: unknown[]) => m.twoFactor(...a),
  verifySecondFactor: (...a: unknown[]) => m.second(...a),
}));

const req = (body?: unknown, method = "POST") =>
  new Request("http://velo.test/api/account/email", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as unknown as NextRequest;

const PASSWORD = "Sup3r!Secret#2026";
beforeEach(async () => {
  process.env.JWT_SECRET = "test-secret";
  process.env.NEXT_PUBLIC_BASE_URL = "https://velo.test";
  delete process.env.VERCEL;
  sessionUser = U;
  throttleDb = createThrottleDb();
  users = createFakeUsers([
    { _id: U, email: "old@example.com", firstname: "Ada", lastname: "L", password: await bcrypt.hash(PASSWORD, 4) },
  ]);
  Object.values(m).forEach((f) => f.mockReset());
  m.allowed.mockResolvedValue(true);
  m.inUse.mockResolvedValue(null);
  m.pending.mockResolvedValue(null);
  m.twoFactor.mockResolvedValue(false);
  m.start.mockResolvedValue({ confirmSecret: "C".repeat(43), cancelSecret: "X".repeat(43), expiresAt: 123 });
  m.second.mockResolvedValue({ ok: true });
  [m.confirmMail, m.requestedMail, m.heldMail, m.existsMail, m.drop].forEach((f) => f.mockResolvedValue(undefined));
});

const ask = async (body: unknown) => {
  const res = await POST(req(body));
  await flushAfter();
  return { status: res.status, body: await res.json() };
};
const GOOD = { newEmail: "New@Example.com", password: PASSWORD };

describe("GET /api/account/email", () => {
  it("needs a session", async () => {
    sessionUser = null;
    expect((await GET()).status).toBe(401);
  });
  it("applies a change whose hold ended while they were away, before reporting", async () => {
    await GET();
    expect(m.applyDue).toHaveBeenCalledWith({ userId: U });
  });
  it("reports whether a change is allowed, blocked, and waiting", async () => {
    m.allowed.mockResolvedValue(false);
    m.twoFactor.mockResolvedValue(true);
    const res = await GET();
    expect((await res.json()).data).toEqual({ allowed: false, blocker: null, twoFactor: true, pending: null });
  });
});

describe("POST /api/account/email", () => {
  it("needs a session", async () => {
    sessionUser = null;
    expect((await ask(GOOD)).status).toBe(401);
  });

  it("is refused while an admin has email changes off", async () => {
    m.allowed.mockResolvedValue(false);
    const out = await ask(GOOD);
    expect(out.status).toBe(403);
    expect(out.body.code).toBe("email_change_off");
    expect(m.start).not.toHaveBeenCalled();
  });

  it("is refused for an account with no password, or a Google-linked one", async () => {
    users.docs[0].password = "";
    expect((await ask(GOOD)).status).toBe(409);
    users.docs[0].password = "hash";
    users.docs[0].providers = { google: { id: "1" } };
    expect((await ask(GOOD)).status).toBe(409);
    expect(m.start).not.toHaveBeenCalled();
  });

  it("refuses a bad or unchanged address before looking at the password", async () => {
    expect((await ask({ ...GOOD, newEmail: "nope" })).status).toBe(400);
    expect((await ask({ ...GOOD, newEmail: "OLD@example.com" })).status).toBe(400);
  });

  it("refuses a wrong or missing password", async () => {
    expect((await ask({ ...GOOD, password: "wrong" })).status).toBe(400);
    expect((await ask({ newEmail: "new@example.com" })).status).toBe(400);
    expect(m.start).not.toHaveBeenCalled();
  });

  it("asks for a current code when two-factor is on", async () => {
    m.twoFactor.mockResolvedValue(true);
    m.second.mockResolvedValue({ ok: false });
    expect((await ask({ ...GOOD, code: "000000" })).status).toBe(400);
    expect(m.start).not.toHaveBeenCalled();
    m.second.mockResolvedValue({ ok: true, method: "totp" });
    expect((await ask({ ...GOOD, code: "123456" })).status).toBe(200);
  });

  it("starts the change: link to the new address, cancel link to the old one, nothing changed yet", async () => {
    const out = await ask(GOOD);
    expect(out).toEqual({ status: 200, body: { data: { pending: { newEmail: "new@example.com", held: false, expiresAt: 123 } } } });
    expect(m.start).toHaveBeenCalledWith(U, "new@example.com");
    expect(m.confirmMail).toHaveBeenCalledWith("new@example.com", expect.anything(), `https://velo.test/accounts/confirm-email-change?token=${"C".repeat(43)}`);
    expect(m.requestedMail).toHaveBeenCalledWith("old@example.com", expect.anything(), "new@example.com", `https://velo.test/accounts/cancel-email-change?token=${"X".repeat(43)}`);
    expect(users.docs[0].email).toBe("old@example.com");
  });

  it("answers the same when the address already has an account, and tells that account's owner instead", async () => {
    m.inUse.mockResolvedValue({ firstname: "Bo", lastname: "K" });
    const out = await ask(GOOD);
    expect(out.status).toBe(200);
    expect(out.body.data.pending.newEmail).toBe("new@example.com");
    expect(m.start).not.toHaveBeenCalled();
    expect(m.confirmMail).not.toHaveBeenCalled();
    expect(m.existsMail).toHaveBeenCalledWith("new@example.com", "Bo", "K", "https://velo.test/accounts/login");
  });

  it("limits tries per account, wrong password or not", async () => {
    let last = 200;
    for (let i = 0; i < 10; i++) last = (await ask({ ...GOOD, password: "wrong" })).status;
    expect(last).toBe(429);
    expect((await ask(GOOD)).status).toBe(429);
  });
});

describe("DELETE /api/account/email", () => {
  it("withdraws the waiting request", async () => {
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect(m.drop).toHaveBeenCalledWith(U);
  });
});

describe("POST /api/account/email/confirm", () => {
  const confirm = async (body: unknown) => {
    const res = await confirmLink(req(body));
    await flushAfter();
    return { status: res.status, body: await res.json() };
  };

  it("refuses a token that cannot be ours without touching the database", async () => {
    expect((await confirm({ token: "short" })).status).toBe(400);
    expect(m.confirm).not.toHaveBeenCalled();
  });

  it("starts the hold and tells the old address, with a fresh way to cancel", async () => {
    m.confirm.mockResolvedValue({ ok: true, userId: U, oldEmail: "old@example.com", newEmail: "new@example.com", applyAt: 999, cancelSecret: "F".repeat(43), firstname: "Ada", lastname: "L" });
    const out = await confirm({ token: newSecret() });
    expect(out).toEqual({ status: 200, body: { data: { email: "new@example.com", applyAt: 999 } } });
    expect(m.heldMail).toHaveBeenCalledWith("old@example.com", expect.anything(), "new@example.com", 999, `https://velo.test/accounts/cancel-email-change?token=${"F".repeat(43)}`);
  });

  it.each([
    ["invalid", 400],
    ["disabled", 403],
    ["taken", 409],
  ])("maps %s to %i", async (reason, status) => {
    m.confirm.mockResolvedValue({ ok: false, reason });
    expect((await confirm({ token: newSecret() })).status).toBe(status);
    expect(m.heldMail).not.toHaveBeenCalled();
  });
});

describe("POST /api/account/email/cancel", () => {
  const cancel = async (body: unknown) => {
    const res = await cancelLink(req(body));
    return { status: res.status, body: await res.json() };
  };
  it("cancels from the old address's link, signed out", async () => {
    sessionUser = null;
    m.cancel.mockResolvedValue({ ok: true, userId: U });
    expect(await cancel({ token: newSecret() })).toEqual({ status: 200, body: { data: { cancelled: true } } });
  });
  it("refuses a used or malformed link", async () => {
    m.cancel.mockResolvedValue({ ok: false });
    expect((await cancel({ token: newSecret() })).status).toBe(400);
    expect((await cancel({ token: "x" })).status).toBe(400);
  });
});
