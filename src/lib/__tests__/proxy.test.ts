/** @jest-environment node */
import { SignJWT } from "jose";
import { NextRequest } from "next/server";

import proxy from "@/proxy";

import { createFakeTokens, hashedRow, legacyRow } from "./helpers/fakeTokens";
import { clearSessionCache } from "../sessions";

let tokens: ReturnType<typeof createFakeTokens>;
let dbDown = false;
const init = jest.fn();

jest.mock("@upstash/ratelimit", () => ({
  Ratelimit: Object.assign(class { limit = async () => ({ success: true }); }, { slidingWindow: () => ({}) }),
}));
jest.mock("@vercel/kv", () => ({ kv: {} }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      init();
      if (dbDown) throw new Error("db down");
      return { tokens: () => tokens.collection };
    }
  },
}));

const USER = "64b7f0c2a1b2c3d4e5f60718";
const sign = (expires = "15d") =>
  new SignJWT({ _id: USER }).setProtectedHeader({ alg: "HS256" }).setExpirationTime(expires).sign(new TextEncoder().encode("test-secret"));

const request = (path: string, cookie?: string) =>
  new NextRequest(`https://velo.test${path}`, { headers: cookie ? { cookie: `velo_12=${cookie}` } : {} });
const passes = (res: Response) => res.status === 200 && res.headers.get("x-middleware-next") === "1";

let token: string;
beforeEach(async () => {
  process.env.JWT_SECRET = "test-secret";
  token = await sign();
  tokens = createFakeTokens([hashedRow(1, token, USER)]);
  dbDown = false;
  init.mockReset();
  clearSessionCache();
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("a protected page", () => {
  it("opens for a signed-in user", async () => {
    expect(passes(await proxy(request("/home", token)))).toBe(true);
  });

  it("opens for a session stored before hashing too", async () => {
    tokens = createFakeTokens([legacyRow(1, token, USER)]);
    expect(passes(await proxy(request("/chats/abc", token)))).toBe(true);
  });

  it("reads the cookie the way the app does (URL-encoded, quoted)", async () => {
    expect(passes(await proxy(request("/home", encodeURIComponent(`"${token}"`))))).toBe(true);
  });

  it("sends a correctly signed token whose session was ended to sign in, and clears the cookie", async () => {
    tokens.rows.splice(0);
    const res = await proxy(request("/home?tab=1", token));
    const location = new URL(res.headers.get("location")!);
    expect(res.status).toBe(307);
    expect(location.pathname).toBe("/accounts/login");
    expect(location.searchParams.get("backto")).toBe("/home?tab=1");
    expect(res.headers.get("set-cookie")).toMatch(/velo_12=;.*Max-Age=0/i);
  });

  it("does the same for another user's session row, an unsigned token and an expired one", async () => {
    tokens.rows[0].userId = "someone-else";
    for (const bad of [token, "forged", await sign("-1s")]) {
      clearSessionCache();
      const res = await proxy(request("/admin", bad));
      expect(res.status).toBe(307);
    }
  });

  it("sends a visitor with no cookie to sign in, without touching the database or setting a cookie", async () => {
    const res = await proxy(request("/home"));
    expect(res.status).toBe(307);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(init).not.toHaveBeenCalled();
  });

  it("asks the session store once for a burst of navigations", async () => {
    for (let i = 0; i < 5; i++) await proxy(request("/home", token));
    expect(tokens.collection.findOne).toHaveBeenCalledTimes(1);
  });

  it("stays open when the session store cannot be reached (an outage locks nobody out)", async () => {
    dbDown = true;
    expect(passes(await proxy(request("/home", token)))).toBe(true);
  });
});

describe("pages that are not protected", () => {
  it("never ask the session store", async () => {
    const res = await proxy(request("/explore", token));
    expect(passes(res)).toBe(true);
    expect(init).not.toHaveBeenCalled();
  });
});
