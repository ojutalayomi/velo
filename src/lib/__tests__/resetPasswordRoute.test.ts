/** @jest-environment node */
import bcrypt from "bcrypt";
import type { NextRequest } from "next/server";

import { POST } from "@/app/api/reset-password/route";
import { hashSecret, newSecret } from "@/lib/accountTokens";

import { createFakeUsers } from "./helpers/fakeUsers";
import { createThrottleDb } from "./helpers/throttleDb";

const deleteMany = jest.fn();
const closeUserSockets = jest.fn();
const sendNotice = jest.fn();
let users: ReturnType<typeof createFakeUsers>;
let throttleDb: ReturnType<typeof createThrottleDb>;

jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => users.collection, tokens: () => ({ deleteMany }), getDb: async () => throttleDb.db };
    }
  },
}));

jest.mock("@/lib/securityNotice", () => ({
  sendSecurityNotice: (...a: unknown[]) => sendNotice(...a),
  requestInfo: () => ({ userAgent: "jest", origin: {} }),
}));
jest.mock("@/lib/socket", () => ({ closeUserSockets: (...a: unknown[]) => closeUserSockets(...a) }));

const NEW = "N3w!Passw0rd#2026";
async function call(payload: unknown, headers: Record<string, string> = {}) {
  const req = new Request("http://velo.test/api/reset-password", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });
  const res = await POST(req as unknown as NextRequest);
  return { status: res.status, body: await res.json(), res };
}

let secret: string;
let hash: jest.SpyInstance;
beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  delete process.env.VERCEL;
  secret = newSecret();
  deleteMany.mockReset().mockResolvedValue({ deletedCount: 2 });
  sendNotice.mockReset().mockResolvedValue(undefined);
  closeUserSockets.mockReset().mockResolvedValue(true);
  throttleDb = createThrottleDb();
  users = createFakeUsers([
    {
      _id: "id1", email: "ada@example.com", isEmailConfirmed: false, password: "old-hash",
      resetToken: hashSecret(secret), resetTokenExpiry: Date.now() + 30 * 60 * 1000, confirmationToken: "pending-link", signupNonceHash: "x",
    },
  ]);
  hash = jest.spyOn(bcrypt, "hash").mockImplementation((async () => "new-hash") as never);
});
afterEach(() => hash.mockRestore());

it("sets the new password, confirms the address and spends the link", async () => {
  const out = await call({ token: secret, password: NEW });
  expect(out.status).toBe(200);
  expect(sendNotice).toHaveBeenCalledWith("id1", "password_changed", expect.anything());
  expect(users.docs[0]).toMatchObject({ password: "new-hash", isEmailConfirmed: true });
  for (const gone of ["resetToken", "resetTokenExpiry", "confirmationToken", "signupNonceHash"]) {
    expect(users.docs[0][gone]).toBeUndefined();
  }
  expect(users.docs[0].password_reset_time).toEqual(expect.any(String));
});

it("works once", async () => {
  expect((await call({ token: secret, password: NEW })).status).toBe(200);
  const again = await call({ token: secret, password: "An0ther!Passw0rd#2026" });
  expect(again.status).toBe(400);
  expect(users.docs[0].password).toBe("new-hash");
});

it("refuses an expired link", async () => {
  users.docs[0].resetTokenExpiry = Date.now() - 1;
  expect((await call({ token: secret, password: NEW })).status).toBe(400);
  expect(users.docs[0].password).toBe("old-hash");
});

it("refuses a wrong link, and one that is not the right shape, before any lookup", async () => {
  expect((await call({ token: newSecret(), password: NEW })).status).toBe(400);
  for (const token of [{ $ne: null }, ["x"], "short", "", null, undefined, hashSecret(secret)]) {
    expect((await call({ token, password: NEW })).status).toBe(400);
  }
  expect(users.collection.findOneAndUpdate).toHaveBeenCalledTimes(1);
  expect(users.docs[0].password).toBe("old-hash");
});

it("does not use up the link on a weak password", async () => {
  for (const password of ["short", "alllowercase1!", { $ne: "" }, "x".repeat(300), undefined]) {
    expect((await call({ token: secret, password })).status).toBe(400);
  }
  expect(hash).not.toHaveBeenCalled();
  expect((await call({ token: secret, password: NEW })).status).toBe(200);
});

it("refuses malformed bodies", async () => {
  for (const payload of ["{bad", "null", "[]", {}]) expect((await call(payload)).status).toBe(400);
});

it("allows 20 attempts an hour from one address, then answers 429 without hashing anything", async () => {
  process.env.VERCEL = "1";
  const ip = { "x-forwarded-for": "203.0.113.9" };
  for (let i = 0; i < 20; i++) expect((await call({ token: newSecret(), password: NEW }, ip)).status).toBe(400);
  hash.mockClear();
  const blocked = await call({ token: secret, password: NEW }, ip);
  expect(blocked.status).toBe(429);
  expect(hash).not.toHaveBeenCalled();
  expect(users.docs[0].password).toBe("old-hash");
});

describe("sessions", () => {
  it("signs the account out everywhere, and closes its live connections", async () => {
    expect((await call({ token: secret, password: NEW })).status).toBe(200);
    expect(deleteMany).toHaveBeenCalledWith({ userId: "id1" });
    expect(closeUserSockets).toHaveBeenCalledWith("id1");
  });

  it("ends nobody's sessions when the link is wrong or the password is weak", async () => {
    await call({ token: newSecret(), password: NEW });
    await call({ token: secret, password: "weak" });
    expect(deleteMany).not.toHaveBeenCalled();
    expect(closeUserSockets).not.toHaveBeenCalled();
  });

  it("does not claim success when the sessions could not be ended (the password is changed, and it says so)", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    deleteMany.mockRejectedValue(new Error("db down"));
    const out = await call({ token: secret, password: NEW });
    expect(out.status).toBe(500);
    expect(out.body.error).toMatch(/password was changed/i);
    expect(users.docs[0].password).toBe("new-hash");
  });
});
