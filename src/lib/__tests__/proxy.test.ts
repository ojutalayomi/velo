/** @jest-environment node */
import { SignJWT } from "jose";
import { NextRequest } from "next/server";

import proxy from "@/proxy";

import { createFakeTokens, hashedRow, legacyRow } from "./helpers/fakeTokens";
import { clearSessionCache } from "../sessions";

let tokens: ReturnType<typeof createFakeTokens>;
const counters = new Map<string, number>();
let redisDown = false;
let redisConfigured = true;
const fakeRedis = {
  eval: async (_script: string, _n: number, key: string) => {
    if (redisDown) throw new Error("redis down");
    const count = (counters.get(key) ?? 0) + 1;
    counters.set(key, count);
    return [count, 30_000];
  },
};
jest.mock("@/lib/redis", () => ({ getRedis: () => (redisConfigured ? fakeRedis : null) }));
let dbDown = false;
const init = jest.fn();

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

const request = (path: string, cookie?: string, headers: Record<string, string> = {}) =>
  new NextRequest(`https://velo.test${path}`, { headers: { ...(cookie ? { cookie: `velo_12=${cookie}` } : {}), ...headers } });
const passes = (res: Response) => res.status === 200 && res.headers.get("x-middleware-next") === "1";

let token: string;
beforeEach(async () => {
  process.env.JWT_SECRET = "test-secret";
  token = await sign();
  tokens = createFakeTokens([hashedRow(1, token, USER)]);
  dbDown = false;
  counters.clear();
  redisDown = false;
  redisConfigured = true;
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

  it("sends a phone to the welcome screen at /accounts, keeping where it was going", async () => {
    const phone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
    const res = await proxy(request("/chats?x=1", undefined, { "user-agent": phone }));
    const location = new URL(res.headers.get("location")!);
    expect(location.pathname).toBe("/accounts");
    expect(location.searchParams.get("backto")).toBe("/chats?x=1");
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

describe("API throttling", () => {
  const limited = (res: Response) => res.status === 429;
  const visitor = (path: string, ip = "9.9.9.9") => request(path, undefined, { "x-forwarded-for": ip });
  beforeEach(() => {
    process.env.VERCEL = "1"; // forwarded addresses are only believed on Vercel
  });
  afterEach(() => {
    delete process.env.VERCEL;
  });

  it("stops a visitor after their allowance, with a Retry-After", async () => {
    for (let i = 0; i < 120; i++) expect(passes(await proxy(visitor("/api/explore")))).toBe(true);
    const res = await proxy(visitor("/api/explore"));
    expect(limited(res)).toBe(true);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("counts visitors separately by address", async () => {
    for (let i = 0; i < 121; i++) await proxy(visitor("/api/explore", "1.1.1.1"));
    expect(passes(await proxy(visitor("/api/explore", "2.2.2.2")))).toBe(true);
  });

  it("counts a signed-in caller as the account, not the shared address", async () => {
    for (let i = 0; i < 130; i++) {
      expect(passes(await proxy(request("/api/explore", token, { "x-forwarded-for": "9.9.9.9" })))).toBe(true);
    }
    for (let i = 0; i < 121; i++) await proxy(visitor("/api/explore"));
    expect(passes(await proxy(request("/api/explore", token, { "x-forwarded-for": "9.9.9.9" })))).toBe(true);
  });

  it("keeps /api/getuser to a lower ceiling", async () => {
    for (let i = 0; i < 30; i++) expect(passes(await proxy(request("/api/getuser", token)))).toBe(true);
    expect(limited(await proxy(request("/api/getuser", token)))).toBe(true);
  });

  it("does not trust a forged cookie to pick the account that is counted", async () => {
    for (let i = 0; i < 120; i++) await proxy(request("/api/explore", "forged", { "x-forwarded-for": "7.7.7.7" }));
    expect(limited(await proxy(request("/api/explore", "forged", { "x-forwarded-for": "7.7.7.7" })))).toBe(true);
  });

  it("leaves the socket server's push calls alone", async () => {
    for (let i = 0; i < 200; i++) expect(passes(await proxy(visitor("/api/push/send")))).toBe(true);
  });

  it("does not count when the address is unknown (everyone would share one bucket)", async () => {
    delete process.env.VERCEL;
    for (let i = 0; i < 200; i++) expect(passes(await proxy(request("/api/explore")))).toBe(true);
  });

  it("lets traffic through when the counter cannot be reached", async () => {
    redisDown = true;
    for (let i = 0; i < 130; i++) expect(passes(await proxy(visitor("/api/explore")))).toBe(true);
  });

  it("does not count at all when REDIS_URL is not set", async () => {
    redisConfigured = false;
    for (let i = 0; i < 200; i++) expect(passes(await proxy(visitor("/api/explore")))).toBe(true);
  });

  it("does not count pages", async () => {
    for (let i = 0; i < 200; i++) await proxy(visitor("/explore"));
    expect(counters.size).toBe(0);
  });
});
