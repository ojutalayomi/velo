/** @jest-environment node */
import bcrypt from "bcrypt";
import type { NextRequest } from "next/server";

import { POST } from "@/app/api/signup/route";
import { createThrottleDb } from "./helpers/throttleDb";

const findOne = jest.fn();
const confirmationEmail = jest.fn();
const storeInDB = jest.fn();
let throttleDb: ReturnType<typeof createThrottleDb>;

jest.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-proto": "https", host: "velo.test" }) }));
jest.mock("uuid", () => ({ v4: () => "uuid-1" }));
jest.mock("@/lib/auth", () => ({ setCookie: jest.fn() }));
jest.mock("@/lib/email", () => ({ confirmationEmail: (...a: unknown[]) => confirmationEmail(...a) }));
jest.mock("@/lib/class/User", () => ({
  SocialMediaUser: class {
    constructor(data: object) {
      Object.assign(this, data);
    }
    storeInDB(...a: unknown[]) {
      return storeInDB(...a);
    }
    createPersonalChatForUser() {
      return Promise.resolve();
    }
  },
}));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => ({ findOne, updateOne: jest.fn() }), getDb: async () => throttleDb.db };
    }
  },
}));

const PASSWORD = "Str0ng!Passw0rd#2026";
const body = (over: Record<string, unknown> = {}) => ({
  firstname: "Ada", lastname: "L", email: "ada@example.com", username: "ada", password: PASSWORD, ...over,
});
function call(payload: unknown, headers: Record<string, string> = {}) {
  const req = new Request("http://velo.test/api/signup", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });
  return POST(req as unknown as NextRequest).then(async (res) => ({ status: res.status, body: await res.json(), res }));
}

let hash: jest.SpyInstance;
beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  delete process.env.VERCEL;
  throttleDb = createThrottleDb();
  [findOne, confirmationEmail, storeInDB].forEach((m) => m.mockReset());
  findOne.mockResolvedValue(null);
  hash = jest.spyOn(bcrypt, "hash").mockImplementation((async () => "hashed") as never);
});
afterEach(() => hash.mockRestore());

it("creates an account and sends one confirmation email", async () => {
  const out = await call(body());
  expect(out).toMatchObject({ status: 200, body: { requiresEmailConfirmation: true } });
  expect(confirmationEmail).toHaveBeenCalledTimes(1);
  expect(storeInDB).toHaveBeenCalledTimes(1);
});

it("stops sending to one inbox after 3 sign-ups an hour, before hashing or emailing", async () => {
  for (let i = 0; i < 3; i++) expect((await call(body())).status).toBe(200);
  hash.mockClear();
  confirmationEmail.mockClear();
  const blocked = await call(body());
  expect(blocked.status).toBe(429);
  expect(blocked.res.headers.get("retry-after")).toMatch(/^\d+$/);
  expect(hash).not.toHaveBeenCalled();
  expect(confirmationEmail).not.toHaveBeenCalled();
});

it("counts an inbox the same however it is written", async () => {
  for (const email of ["ada@example.com", "ADA@example.com", "Ada@Example.com"]) await call(body({ email }));
  expect((await call(body({ email: "ADA@EXAMPLE.COM" }))).status).toBe(429);
});

it("does not let one inbox's limit affect another", async () => {
  for (let i = 0; i < 4; i++) await call(body());
  expect((await call(body({ email: "grace@example.com", username: "grace" }))).status).toBe(200);
});

it("caps one address at 20 sign-ups an hour when the address can be trusted", async () => {
  process.env.VERCEL = "1";
  const statuses: number[] = [];
  for (let i = 0; i < 22; i++) {
    statuses.push((await call(body({ email: `user${i}@example.com`, username: `user${i}` }), { "x-forwarded-for": "203.0.113.9" })).status);
  }
  expect(statuses.slice(0, 20)).toEqual(Array(20).fill(200));
  expect(statuses.slice(20)).toEqual([429, 429]);
  expect((await call(body({ email: "other@example.com", username: "other" }), { "x-forwarded-for": "203.0.113.10" })).status).toBe(200);
});

it("does not pool everyone into one bucket when no address is available", async () => {
  for (let i = 0; i < 25; i++) {
    expect((await call(body({ email: `user${i}@example.com`, username: `user${i}` }), { "x-forwarded-for": "6.6.6.6" })).status).toBe(200);
  }
});

it("refuses non-string fields before any database lookup", async () => {
  for (const payload of [
    body({ username: { $ne: null } }),
    body({ email: { $ne: null } }),
    body({ password: { $ne: "" } }),
    body({ firstname: ["a"] }),
    "{not json",
    "null",
  ]) {
    expect((await call(payload)).status).toBe(400);
  }
  expect(findOne).not.toHaveBeenCalled();
  expect(hash).not.toHaveBeenCalled();
  expect(confirmationEmail).not.toHaveBeenCalled();
});

it("still rejects a bad email address and a weak password", async () => {
  expect((await call(body({ email: "not-an-email" }))).status).toBe(400);
  expect((await call(body({ password: "short" }))).status).toBe(400);
});
