/** @jest-environment node */
import type { NextRequest } from "next/server";

import { POST } from "@/app/api/forgot-password/route";
import { hashSecret } from "@/lib/accountTokens";

import { flushAfter } from "./helpers/after";
import { createFakeUsers } from "./helpers/fakeUsers";
import { createThrottleDb } from "./helpers/throttleDb";

const passwordResetEmail = jest.fn();
let users: ReturnType<typeof createFakeUsers>;
let throttleDb: ReturnType<typeof createThrottleDb>;

jest.mock("next/headers", () => ({ headers: async () => new Headers({ host: "evil.example" }) }));
const applyDue = jest.fn();
jest.mock("@/lib/emailChange", () => ({ applyDueEmailChanges: (...a: unknown[]) => applyDue(...a) }));
jest.mock("@/lib/email", () => ({ passwordResetEmail: (...a: unknown[]) => passwordResetEmail(...a) }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => users.collection, getDb: async () => throttleDb.db };
    }
  },
}));

async function call(payload: unknown) {
  const req = new Request("http://velo.test/api/forgot-password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });
  const res = await POST(req as unknown as NextRequest);
  await flushAfter();
  return { status: res.status, body: await res.json(), res };
}

const confirmed = { _id: "id1", email: "ada@example.com", firstname: "Ada", lastname: "L", isEmailConfirmed: true, password: "hash" };
beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  process.env.NEXT_PUBLIC_BASE_URL = "https://velo.test";
  delete process.env.VERCEL;
  passwordResetEmail.mockReset();
  applyDue.mockReset().mockResolvedValue(undefined);
  throttleDb = createThrottleDb();
  users = createFakeUsers([confirmed, { _id: "id2", email: "pending@example.com", firstname: "P", lastname: "P", isEmailConfirmed: false }]);
});

it("emails a link for a confirmed account, and stores only the hash of its secret", async () => {
  const out = await call({ email: "ada@example.com" });
  expect(out.status).toBe(200);
  expect(passwordResetEmail).toHaveBeenCalledTimes(1);
  const link = new URL(passwordResetEmail.mock.calls[0][3]);
  expect(link.origin + link.pathname).toBe("https://velo.test/accounts/reset-password");
  const secret = link.searchParams.get("token")!;
  expect(users.docs[0].resetToken).toBe(hashSecret(secret));
  expect(JSON.stringify(users.docs[0])).not.toContain(secret);
  expect(users.docs[0].resetTokenExpiry as number).toBeGreaterThan(Date.now());
});

it("applies an email change whose hold is over before looking the address up", async () => {
  await call({ email: "ada@example.com" });
  expect(applyDue).toHaveBeenCalledWith({ email: "ada@example.com" });
});

it("builds the link from the configured address, never from the Host header", async () => {
  await call({ email: "ada@example.com" });
  expect(passwordResetEmail.mock.calls[0][3]).not.toContain("evil.example");
});

it("gives the same answer for an unknown address, an unconfirmed one and a known one", async () => {
  const known = await call({ email: "ada@example.com" });
  const unknown = await call({ email: "nobody@example.com" });
  const pending = await call({ email: "pending@example.com" });
  expect(unknown).toMatchObject({ status: known.status, body: known.body });
  expect(pending).toMatchObject({ status: known.status, body: known.body });
  expect(passwordResetEmail).toHaveBeenCalledTimes(1);
  expect(users.docs[1].resetToken).toBeUndefined();
});

it("replaces an earlier link when another is asked for", async () => {
  await call({ email: "ada@example.com" });
  const first = users.docs[0].resetToken;
  await call({ email: "ada@example.com" });
  expect(users.docs[0].resetToken).not.toBe(first);
});

it("allows 3 requests an hour for one inbox, however it is written, then answers 429", async () => {
  for (const email of ["ada@example.com", "ADA@example.com", "Ada@Example.com"]) expect((await call({ email })).status).toBe(200);
  passwordResetEmail.mockClear();
  const blocked = await call({ email: "ada@example.com" });
  expect(blocked.status).toBe(429);
  expect(blocked.res.headers.get("retry-after")).toMatch(/^\d+$/);
  expect(passwordResetEmail).not.toHaveBeenCalled();
  expect((await call({ email: "pending@example.com" })).status).toBe(200);
});

it("refuses anything that is not an email address, without touching the database", async () => {
  for (const payload of [{ email: { $ne: null } }, { email: ["a@b.co"] }, { email: "nope" }, { email: "" }, {}, "{bad", "null", { email: "a".repeat(300) + "@x.co" }]) {
    expect((await call(payload)).status).toBe(400);
  }
  expect(users.collection.findOne).not.toHaveBeenCalled();
});

it("finds the account whatever case the address is written in or stored in", async () => {
  users.docs[0].email = "Ada@Example.com";
  await call({ email: "  ADA@example.COM " });
  expect(passwordResetEmail).toHaveBeenCalledTimes(1);
});
