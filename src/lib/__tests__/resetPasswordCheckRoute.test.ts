/** @jest-environment node */
import type { NextRequest } from "next/server";

import { POST } from "@/app/api/reset-password/check/route";
import { hashSecret, newSecret } from "@/lib/accountTokens";

import { createFakeUsers } from "./helpers/fakeUsers";
import { createThrottleDb } from "./helpers/throttleDb";

let users: ReturnType<typeof createFakeUsers>;
let throttleDb: ReturnType<typeof createThrottleDb>;

jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => users.collection, getDb: async () => throttleDb.db };
    }
  },
}));

async function call(payload: unknown, headers: Record<string, string> = {}) {
  const req = new Request("http://velo.test/api/reset-password/check", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });
  const res = await POST(req as unknown as NextRequest);
  return { status: res.status, body: await res.json() };
}

let secret: string;
beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  delete process.env.VERCEL;
  secret = newSecret();
  throttleDb = createThrottleDb();
  users = createFakeUsers([
    { _id: "id1", resetToken: hashSecret(secret), resetTokenExpiry: Date.now() + 30 * 60 * 1000 },
  ]);
});

it("says a live link is valid, and does not spend it", async () => {
  expect(await call({ token: secret })).toEqual({ status: 200, body: { valid: true } });
  expect(await call({ token: secret })).toEqual({ status: 200, body: { valid: true } });
  expect(users.docs[0].resetToken).toBe(hashSecret(secret));
});

it("says an unknown, expired or malformed link is not valid", async () => {
  expect((await call({ token: newSecret() })).body).toEqual({ valid: false });
  users.docs[0].resetTokenExpiry = Date.now() - 1000;
  expect((await call({ token: secret })).body).toEqual({ valid: false });
  expect((await call({ token: "short" })).body).toEqual({ valid: false });
  expect((await call({})).body).toEqual({ valid: false });
  expect((await call("not json")).body).toEqual({ valid: false });
});

it("is limited per address, with the same allowance as submitting", async () => {
  const headers = { "x-forwarded-for": "9.9.9.9" };
  process.env.VERCEL = "1";
  let last = 200;
  for (let i = 0; i < 25; i++) last = (await call({ token: secret }, headers)).status;
  expect(last).toBe(429);
});
